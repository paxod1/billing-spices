import fs from 'fs';
import path from 'path';

export interface BrandConfig {
  companyName: string;
  tagline: string;
  subTagline: string;
  address: string;
  phone: string;
  email: string;
  gstin: string;
}

const DEFAULT_BRAND: BrandConfig = {
  companyName: 'Isra Spices',
  tagline: 'Wholesale & Retail Spice Merchants',
  subTagline: 'Idukki • Spice ERP',
  address: 'Main Bazaar Road, Kumily, Idukki, Kerala - 685509',
  phone: '+91 94470 55123',
  email: 'accounts@israspices.in',
  gstin: '32AAACI1234F1Z5',
};

export function getBrandConfig(): BrandConfig {
  let fileBrand: Partial<BrandConfig> = {};

  try {
    // backend/src/utils -> repo root/brand.local.json
    const localBrandPath = path.resolve(__dirname, '..', '..', '..', 'brand.local.json');
    if (fs.existsSync(localBrandPath)) {
      const raw = fs.readFileSync(localBrandPath, 'utf8');
      fileBrand = JSON.parse(raw) as Partial<BrandConfig>;
    }
  } catch {
    // Fallback to env/default if brand.local.json is unreadable
  }

  return {
    companyName: process.env.BRAND_NAME || fileBrand.companyName || DEFAULT_BRAND.companyName,
    tagline: process.env.BRAND_TAGLINE || fileBrand.tagline || DEFAULT_BRAND.tagline,
    subTagline: process.env.BRAND_SUBTAGLINE || fileBrand.subTagline || DEFAULT_BRAND.subTagline,
    address: process.env.BRAND_ADDRESS ?? fileBrand.address ?? DEFAULT_BRAND.address,
    phone: process.env.BRAND_PHONE ?? fileBrand.phone ?? DEFAULT_BRAND.phone,
    email: process.env.BRAND_EMAIL ?? fileBrand.email ?? DEFAULT_BRAND.email,
    gstin: process.env.BRAND_GSTIN ?? fileBrand.gstin ?? DEFAULT_BRAND.gstin,
  };
}
