/**
 * Malware scanning for uploads.
 *
 * The scanner sits behind an interface so the upload path does not care which
 * one runs. Two rules matter more than the implementation:
 *
 *   1. Nothing claims a file was scanned when it was not. With no scanner
 *      configured, files are stored as UNSCANNED and that is visible in the
 *      upload response, the file record and /health.
 *   2. A scan that cannot complete is an error, not a pass. An unreachable
 *      clamd fails the upload rather than accepting the bytes silently.
 */
import { Injectable, Logger } from '@nestjs/common';
import { connect, Socket } from 'node:net';

export type ScanVerdict = 'CLEAN' | 'INFECTED' | 'UNSCANNED';

export interface ScanResult {
  verdict: ScanVerdict;
  signature?: string;
  scanner: string;
}

export interface MalwareScanner {
  readonly name: string;
  scan(body: Buffer): Promise<ScanResult>;
}

/**
 * clamd over TCP using the INSTREAM command: `zINSTREAM\0`, then each chunk as a
 * 4-byte big-endian length followed by its bytes, then a zero-length chunk. The
 * daemon replies `stream: OK` or `stream: <Signature> FOUND`.
 */
export class ClamAvScanner implements MalwareScanner {
  readonly name = 'clamd';

  constructor(private readonly host: string, private readonly port: number, private readonly timeoutMs = 10_000) {}

  scan(body: Buffer): Promise<ScanResult> {
    return new Promise<ScanResult>((resolve, reject) => {
      const socket: Socket = connect({ host: this.host, port: this.port });
      const chunks: Buffer[] = [];
      let settled = false;

      const finish = (err: Error | null, result?: ScanResult) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        if (err) reject(err);
        else resolve(result!);
      };

      socket.setTimeout(this.timeoutMs, () => finish(new Error('Malware scanner timed out')));

      socket.on('error', (err) => finish(err));
      socket.on('close', () => {
        const reply = Buffer.concat(chunks).toString('utf8').replace(/\0+$/, '').trim();
        if (!reply) return finish(new Error('Malware scanner closed the connection without a verdict'));
        if (/\bOK$/.test(reply)) return finish(null, { verdict: 'CLEAN', scanner: this.name });
        const found = reply.match(/^stream:\s*(.+?)\s+FOUND$/);
        if (found) return finish(null, { verdict: 'INFECTED', signature: found[1], scanner: this.name });
        return finish(new Error(`Unexpected malware scanner reply: ${reply.slice(0, 120)}`));
      });

      socket.on('connect', () => {
        socket.write('zINSTREAM\0');
        // 64 KiB chunks keep memory flat for large uploads.
        for (let offset = 0; offset < body.length; offset += 64 * 1024) {
          const slice = body.subarray(offset, Math.min(offset + 64 * 1024, body.length));
          const size = Buffer.alloc(4);
          size.writeUInt32BE(slice.length, 0);
          socket.write(size);
          socket.write(slice);
        }
        socket.write(Buffer.alloc(4));
      });

      socket.on('data', (chunk) => chunks.push(chunk));
    });
  }
}

/** No scanner configured: files are stored, marked UNSCANNED, and said to be. */
export class NoopScanner implements MalwareScanner {
  readonly name = 'none';
  async scan(): Promise<ScanResult> {
    return { verdict: 'UNSCANNED', scanner: 'none' };
  }
}

@Injectable()
export class ScannerService {
  private readonly logger = new Logger('Scanner');
  readonly scanner: MalwareScanner;

  constructor() {
    const mode = (process.env.MALWARE_SCANNER || 'none').toLowerCase();
    if (mode === 'clamd') {
      const host = process.env.CLAMAV_HOST || '127.0.0.1';
      const port = Number(process.env.CLAMAV_PORT) || 3310;
      this.scanner = new ClamAvScanner(host, port);
      this.logger.log(`Malware scanning enabled: clamd at ${host}:${port}`);
    } else {
      this.scanner = new NoopScanner();
      this.logger.warn('No malware scanner configured: uploads are stored as UNSCANNED, not scanned.');
    }
  }

  get configured(): boolean {
    return this.scanner.name !== 'none';
  }

  status(): { scanner: string; configured: boolean } {
    return { scanner: this.scanner.name, configured: this.configured };
  }

  scan(body: Buffer): Promise<ScanResult> {
    return this.scanner.scan(body);
  }
}
