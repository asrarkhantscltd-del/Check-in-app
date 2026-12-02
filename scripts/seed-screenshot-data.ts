import { db } from '../server/db';
import { users, checkIns, personalConnections, privacySettings, subscriptions } from '../shared/schema';
import { randomUUID } from 'crypto';
import { eq, or, and } from 'drizzle-orm';

const SCREENSHOT_USER_ID = 'screenshot-user-001';

const TEST_USERS = [
  {
    id: SCREENSHOT_USER_ID,
    username: 'demo_user',
    firstName: 'Sarah',
    lastName: 'Mitchell',
    mobile: '+447700900001',
    email: 'sarah@example.com',
    dateOfBirth: '1990-03-15',
    country: 'UK',
    password: 'hashed_password_placeholder',
    role: 'INDIVIDUAL',
    mobileVerified: true,
    avatarUrl: null,
  },
  {
    id: 'connection-user-001',
    username: 'john_doe',
    firstName: 'John',
    lastName: 'Mitchell',
    mobile: '+447700900101',
    email: 'john@example.com',
    dateOfBirth: '1988-07-22',
    country: 'UK',
    password: 'hashed_password_placeholder',
    role: 'INDIVIDUAL',
    mobileVerified: true,
    avatarUrl: null,
  },
  {
    id: 'connection-user-002',
    username: 'emma_wilson',
    firstName: 'Emma',
    lastName: 'Wilson',
    mobile: '+447700900102',
    email: 'emma@example.com',
    dateOfBirth: '1992-11-08',
    country: 'UK',
    password: 'hashed_password_placeholder',
    role: 'INDIVIDUAL',
    mobileVerified: true,
    avatarUrl: null,
  },
  {
    id: 'connection-user-003',
    username: 'mike_taylor',
    firstName: 'Michael',
    lastName: 'Taylor',
    mobile: '+447700900103',
    email: 'mike@example.com',
    dateOfBirth: '1985-02-14',
    country: 'UK',
    password: 'hashed_password_placeholder',
    role: 'INDIVIDUAL',
    mobileVerified: true,
    avatarUrl: null,
  },
  {
    id: 'connection-user-004',
    username: 'lisa_brown',
    firstName: 'Lisa',
    lastName: 'Brown',
    mobile: '+447700900104',
    email: 'lisa@example.com',
    dateOfBirth: '1995-09-30',
    country: 'UK',
    password: 'hashed_password_placeholder',
    role: 'INDIVIDUAL',
    mobileVerified: true,
    avatarUrl: null,
  },
];

const CHECK_INS = [
  {
    userId: 'connection-user-001',
    status: 'GREEN',
    note: 'Had a great morning walk with the dog!',
    isAnonymous: false,
    hoursAgo: 2,
  },
  {
    userId: 'connection-user-002',
    status: 'AMBER',
    note: 'Feeling a bit tired today, but managing okay.',
    isAnonymous: false,
    hoursAgo: 4,
  },
  {
    userId: 'connection-user-003',
    status: 'GREEN',
    note: null,
    isAnonymous: false,
    hoursAgo: 6,
  },
  {
    userId: 'connection-user-004',
    status: 'RED',
    note: 'Having a tough day. Would appreciate some support.',
    isAnonymous: false,
    hoursAgo: 1,
  },
  {
    userId: SCREENSHOT_USER_ID,
    status: 'GREEN',
    note: 'Feeling positive and ready for the week!',
    isAnonymous: false,
    hoursAgo: 3,
  },
];

async function cleanupTestData() {
  console.log('Cleaning up existing test data...');
  
  const testUserIds = TEST_USERS.map(u => u.id);
  
  for (const userId of testUserIds) {
    await db.delete(checkIns).where(eq(checkIns.userId, userId));
    await db.delete(privacySettings).where(eq(privacySettings.userId, userId));
    await db.delete(subscriptions).where(eq(subscriptions.beneficiaryUserId, userId));
    await db.delete(personalConnections).where(
      or(
        eq(personalConnections.userAId, userId),
        eq(personalConnections.userBId, userId)
      )
    );
  }
  
  for (const userId of testUserIds) {
    await db.delete(users).where(eq(users.id, userId));
  }
}

async function seedUsers() {
  console.log('Creating test users...');
  
  const now = new Date();
  
  for (const user of TEST_USERS) {
    await db.insert(users).values({
      ...user,
      createdAt: now,
      updatedAt: now,
    }).onConflictDoNothing();
    console.log(`  Created user: ${user.firstName} ${user.lastName}`);
  }
}

async function seedConnections() {
  console.log('Creating connections...');
  
  const now = new Date();
  const connectionUserIds = TEST_USERS.filter(u => u.id !== SCREENSHOT_USER_ID).map(u => u.id);
  
  for (const connectedUserId of connectionUserIds) {
    await db.insert(personalConnections).values({
      id: randomUUID(),
      userAId: SCREENSHOT_USER_ID,
      userBId: connectedUserId,
      status: 'ACCEPTED',
      createdAt: now,
    }).onConflictDoNothing();
    
    const user = TEST_USERS.find(u => u.id === connectedUserId);
    console.log(`  Connected with: ${user?.firstName} ${user?.lastName}`);
  }
}

async function seedCheckIns() {
  console.log('Creating check-ins...');
  
  for (const checkIn of CHECK_INS) {
    const createdAt = new Date();
    createdAt.setHours(createdAt.getHours() - checkIn.hoursAgo);
    
    await db.insert(checkIns).values({
      id: randomUUID(),
      userId: checkIn.userId,
      status: checkIn.status,
      note: checkIn.note,
      isAnonymous: checkIn.isAnonymous,
      imageUrl: null,
      createdAt,
    });
    
    const user = TEST_USERS.find(u => u.id === checkIn.userId);
    console.log(`  ${user?.firstName}: ${checkIn.status}`);
  }
}

async function seedPrivacySettings() {
  console.log('Creating privacy settings...');
  
  const now = new Date();
  
  for (const user of TEST_USERS) {
    await db.insert(privacySettings).values({
      id: randomUUID(),
      userId: user.id,
      shareStatusWithConnections: true,
      shareNoteWithConnections: true,
      allowAlertSubscriptions: true,
      showInCommunityFeed: true,
      createdAt: now,
      updatedAt: now,
    }).onConflictDoNothing();
  }
}

async function seedSubscriptions() {
  console.log('Creating subscriptions...');
  
  const now = new Date();
  const trialEnd = new Date();
  trialEnd.setDate(trialEnd.getDate() + 30);
  
  for (const user of TEST_USERS) {
    await db.insert(subscriptions).values({
      id: randomUUID(),
      payerType: 'USER',
      payerId: user.id,
      beneficiaryUserId: user.id,
      status: 'TRIAL',
      trialEndAt: trialEnd,
      graceEndAt: null,
      createdAt: now,
    }).onConflictDoNothing();
  }
}

async function main() {
  console.log('='.repeat(50));
  console.log('Seeding Screenshot Test Data');
  console.log('='.repeat(50));
  console.log('');
  
  try {
    await cleanupTestData();
    await seedUsers();
    await seedConnections();
    await seedCheckIns();
    await seedPrivacySettings();
    await seedSubscriptions();
    
    console.log('');
    console.log('='.repeat(50));
    console.log('Test data seeded successfully!');
    console.log('='.repeat(50));
    console.log(`\nMain user: ${TEST_USERS[0].firstName} ${TEST_USERS[0].lastName}`);
    console.log(`Connections: ${TEST_USERS.length - 1}`);
    console.log(`Check-ins: ${CHECK_INS.length}`);
  } catch (error) {
    console.error('Error seeding data:', error);
    process.exit(1);
  }
  
  process.exit(0);
}

main();
