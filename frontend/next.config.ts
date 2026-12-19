import type { NextConfig } from 'next';
import { config } from 'dotenv';

// 로컬 개발: 저장소 루트의 .env 도 읽는다 (frontend/.env.local 이 있으면 그 값이 우선).
// Vercel 에서는 대시보드 환경변수를 쓴다.
config({ path: '../.env', quiet: true });

const nextConfig: NextConfig = {
  serverExternalPackages: ['xlsx'],
};

export default nextConfig;
