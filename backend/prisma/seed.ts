import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('Start seeding...');

  // Clean up
  await prisma.link.deleteMany();
  await prisma.operation.deleteMany();
  await prisma.resource.deleteMany();

  // Create Resources
  const r1 = await prisma.resource.create({
    data: {
      name: '资源 A (机器 1)',
      group: '工厂 1'
    }
  });

  const r2 = await prisma.resource.create({
    data: {
      name: '资源 B (质检台)',
      group: '工厂 1'
    }
  });

  const r3 = await prisma.resource.create({
    data: {
      name: '操作员强子',
      group: '员工组'
    }
  });

  // Create Operations
  const now = Math.floor(Date.now() / 1000);
  
  // Op 1 on Resource A
  const op1 = await prisma.operation.create({
    data: {
      resourceId: r1.id,
      startSec: now,
      endSec: now + 3600, // 1 hour
      qty: 100,
      colour: '#3b82f6', // blue-500
      progress: 50
    }
  });

  // Op 2 on Resource B (Chinese)
  const op2 = await prisma.operation.create({
    data: {
      resourceId: r2.id,
      startSec: now + 1800,
      endSec: now + 5400,
      qty: 200,
      colour: '#ef4444', // red-500
      locked: true
    }
  });

    // Op 3 on Resource B (Chinese)
  const op3 = await prisma.operation.create({
    data: {
      resourceId: r2.id,
      startSec: now + 7200,
      endSec: now + 10800,
      qty: 150,
      colour: '#ef4444', // red-500
      locked: false
    }
  });

  // Op 4 on Operator John
  const op4 = await prisma.operation.create({
    data: {
      resourceId: r3.id,
      startSec: now,
      endSec: now + 28800, // 8 hours
      qty: 1,
      colour: '#10b981' // green-500
    }
  });

  // Create Links
  console.log('Creating links...');
  
  // Op1 -> Op2 (FS)
  await prisma.link.create({
    data: {
      fromOpId: op1.id,
      toOpId: op2.id,
      type: 'FS',
      offsetSec: 0
    }
  });

  // Op2 -> Op3 (FS)
  await prisma.link.create({
    data: {
      fromOpId: op2.id,
      toOpId: op3.id,
      type: 'FS',
      offsetSec: 0
    }
  });

  console.log('Seeding finished.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
