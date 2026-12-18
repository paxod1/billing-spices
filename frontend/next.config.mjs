import fs from 'fs';
import path from 'path';

/** @type {import('next').NextConfig} */
const apiOrigin = process.env.API_URL || 'http://localhost:4000';

let localBrand = {};
try {
  const brandPath = path.resolve(process.cwd(), '..', 'brand.local.json');
  if (fs.existsSync(brandPath)) {
    localBrand = JSON.parse(fs.readFileSync(brandPath, 'utf8'));
  }
} catch {
  localBrand = {};
}

const nextConfig = {
  distDir: process.env.NEXT_DIST_DIR || '.next',
  transpilePackages: ['recharts'],
  env: {
    NEXT_PUBLIC_BRAND_NAME:
      process.env.NEXT_PUBLIC_BRAND_NAME || localBrand.companyName || 'Isra Spices',
    NEXT_PUBLIC_BRAND_TAGLINE:
      process.env.NEXT_PUBLIC_BRAND_TAGLINE ||
      localBrand.tagline ||
      'Wholesale & Retail Spice Merchants',
    NEXT_PUBLIC_BRAND_SUBTAGLINE:
      process.env.NEXT_PUBLIC_BRAND_SUBTAGLINE ||
      localBrand.subTagline ||
      'Spice Billing & Accounting ERP',
    NEXT_PUBLIC_BRAND_ADDRESS:
      process.env.NEXT_PUBLIC_BRAND_ADDRESS || localBrand.address || 'Kerala, India',
  },
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: `${apiOrigin}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
