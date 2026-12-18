import { prisma } from '../src/lib/prisma';
import { hashPassword } from '../src/utils/auth';
import { getBrandConfig } from '../src/utils/brand';
import { ensureUserWorkspace } from '../src/utils/workspace';

async function main() {
  const brand = getBrandConfig();
  console.log(`Ensuring Admin & Super Admin logins for "${brand.companyName}" (non-destructive)...`);

  const adminUser = await prisma.user.upsert({
    where: { username: 'admin' },
    update: {},
    create: {
      username: 'admin',
      name: `${brand.companyName} Admin`,
      role: 'ADMIN',
      passwordHash: hashPassword('admin123'),
    },
  });
  await ensureUserWorkspace(adminUser.id);

  const superAdminUser = await prisma.user.upsert({
    where: { username: 'superadmin' },
    update: {},
    create: {
      username: 'superadmin',
      name: `${brand.companyName} Super Admin`,
      role: 'SUPER_ADMIN',
      passwordHash: hashPassword('superadmin123'),
    },
  });
  await ensureUserWorkspace(superAdminUser.id);

  console.log('Seed check complete. Existing data & balances preserved.');
}

main()
  .catch((e) => {
    console.error('Seed error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
