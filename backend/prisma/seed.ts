import { prisma } from '../src/lib/prisma';
import { hashPassword } from '../src/utils/auth';
import { ensureUserWorkspace } from '../src/utils/workspace';

async function main() {
  console.log('Ensuring Admin & Super Admin logins and isolated workspaces exist (non-destructive)...');

  const adminUser = await prisma.user.upsert({
    where: { username: 'admin' },
    update: {},
    create: {
      username: 'admin',
      name: 'Isra Spices Admin',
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
      name: 'Isra Spices Super Admin',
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
