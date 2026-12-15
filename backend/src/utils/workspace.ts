import { prisma } from '../lib/prisma';
import { STANDARD_ACCOUNTS } from './accounting';

/**
 * Ensures a user's isolated CompanySetting and 12 Chart of Accounts exist
 * without altering any existing balances or other users' workspaces.
 */
export async function ensureUserWorkspace(userId: number) {
  await prisma.companySetting.upsert({
    where: { userId },
    update: {},
    create: {
      userId,
      companyName: 'Isra Spices',
      tagline: 'Wholesale & Retail Spice Merchants',
      address: 'Main Bazaar Road, Kumily, Idukki, Kerala - 685509',
      phone: '+91 94470 55123',
      email: 'accounts@israspices.in',
      gstin: '32AAACI1234F1Z5',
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
