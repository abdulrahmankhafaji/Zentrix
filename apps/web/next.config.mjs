/** @type {import('next').NextConfig} */
const API_INTERNAL = process.env.API_INTERNAL_URL || 'http://127.0.0.1:4000';

const nextConfig = {
  images: { unoptimized: true },
  reactStrictMode: true,
  async rewrites() {
    return [
      { source: '/api/v1/:path*', destination: `${API_INTERNAL}/api/v1/:path*` },
      { source: '/api/docs/:path*', destination: `${API_INTERNAL}/api/docs/:path*` },
      { source: '/api/docs', destination: `${API_INTERNAL}/api/docs` },
      { source: '/socket.io/:path*', destination: `${API_INTERNAL}/socket.io/:path*` },
    ];
  },
};

export default nextConfig;
