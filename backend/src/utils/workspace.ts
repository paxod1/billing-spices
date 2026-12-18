import { prisma } from '../lib/prisma';
import { STANDARD_ACCOUNTS } from './accounting';
import { getBrandConfig } from './brand';

/**
 * Ensures a user's isolated CompanySetting and Chart of Accounts exist
 * without altering any existing balances or other users' workspaces.
 */
export async function ensureUserWorkspace(userId: number) {
  const brand = getBrandConfig();
  await prisma.companySetting.upsert({
    where: { userId },
    update: {},
    create: {
      userId,
      companyName: brand.companyName,
      tagline: brand.tagline,
      address: brand.address,
      phone: brand.phone,
      email: brand.email,
      gstin: brand.gstin,
      defaultUnit: 'KG',
    },
  });

  for (const acc of STANDARD_ACCOUNTS) {
    await prisma.account.upsert({
      where: { userId_code: { userId, code: acc.code } },
      update: {},
      create: {
        userId,
        code: acc.code,
        name: acc.name,
        type: acc.type,
        normalBalance: acc.normalBalance,
        isSystem: true,
        balance: 0,
      },
    });
  }
}
