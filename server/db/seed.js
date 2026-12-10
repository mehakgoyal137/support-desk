// Demo data. Instead of inserting finished rows, it replays each ticket's history through the real
// service functions with past timestamps. That way every seeded ticket obeys the same lifecycle,
// SLA and timeline rules as a ticket created through the UI.
//
//   node db/seed.js             seed (fails if users already exist)
//   node db/seed.js --if-empty  seed only when the database has no users (used on deploy)

const bcrypt = require('bcryptjs');
const { requireEnv } = require('../src/config');
requireEnv('DATABASE_URL');
const { pool, tx } = require('../src/db');
const svc = require('../src/services/tickets');

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// Deterministic random numbers so every seed produces the same demo.
function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261209);
const chance = (p) => rand() < p;
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const between = (a, b) => a + rand() * (b - a);

const USERS = [
  { name: 'Sam Supervisor', email: 'supervisor@demo.test', role: 'supervisor', password: 'Supervisor@123' },
  { name: 'Asha Verma', email: 'asha@demo.test', role: 'agent', password: 'Agent@123' },
  { name: 'Rahul Mehta', email: 'rahul@demo.test', role: 'agent', password: 'Agent@123' },
  { name: 'Meera Iyer', email: 'meera@demo.test', role: 'agent', password: 'Agent@123' },
  { name: 'Dev Kapoor', email: 'dev@demo.test', role: 'agent', password: 'Agent@123' },
];

const REQUESTERS = [
  ['Ananya Rao', 'ananya@northwind.example'], ['Ben Carter', 'ben@contoso.example'],
  ['Chen Li', 'chen@fabrikam.example'], ['Diego Alvarez', 'diego@globex.example'],
  ['Fatima Khan', 'fatima@initech.example'], ['Grace Kim', 'grace@umbrella.example'],
  ['Harish Nair', 'harish@hooli.example'], ['Isla Brown', 'isla@acme.example'],
  ['Jonas Weber', 'jonas@vandelay.example'], ['Kavya Shah', 'kavya@stark.example'],
];

const TEMPLATES = {
  bug: [
    ['Export to PDF crashes on large reports', 'When I export a report with more than 200 rows the page freezes and then shows an error.'],
    ['Dashboard charts not loading', 'Since this morning the charts on our dashboard show a spinner forever. Tried two browsers.'],
    ['Login page loops back to sign in', 'After entering my password I land on the sign-in page again. Cleared cookies, no change.'],
    ['Search returns duplicate results', 'Searching for a customer name lists the same record three times.'],
    ['Notifications sent twice', 'Every team member gets each email notification twice since the last update.'],
    ['Date picker shows wrong month', 'The date picker opens on the previous month when our timezone is set to IST.'],
  ],
  billing: [
    ['Charged twice this month', 'Our card was charged twice for the December invoice. Please refund one.'],
    ['Need GST number on invoice', 'Our finance team needs our GST number printed on all invoices from now on.'],
    ['Upgrade to annual plan', 'We would like to move from monthly to annual billing. How is the remaining month handled?'],
    ['Invoice shows wrong seat count', 'We have 12 seats but were billed for 15.'],
  ],
  how_to: [
    ['How do I add a new team member?', 'I am the admin but cannot find where to invite a colleague.'],
    ['Can we bulk import contacts?', 'We have 3,000 contacts in a spreadsheet. Is there an import option?'],
    ['How to set up SSO', 'We use Google Workspace and want everyone to sign in with it.'],
    ['Where are API keys?', 'Our developer needs an API key to connect our CRM.'],
  ],
  account: [
    ['Transfer account ownership', 'Our previous admin left the company. Please move ownership to me.'],
    ['Delete old workspace', 'We created a test workspace by mistake and want it removed.'],
    ['Change company name on account', 'We rebranded and need the account name updated.'],
  ],
  other: [
    ['Feature request: dark mode', 'Our support team works late shifts and would love a dark theme.'],
    ['Question about data residency', 'Is our data stored in India or abroad? Compliance is asking.'],
  ],
};

const AGENT_REPLIES = [
  'Thanks for reaching out. I am looking into this now and will update you shortly.',
  'I have reproduced the issue on our side and raised it with engineering.',
  'Could you share a screenshot and the approximate time this happened?',
  'This should now be fixed. Could you confirm it works on your side?',
];
const CUSTOMER_REPLIES = [
  'Here is the screenshot you asked for. It happened around 10am.',
  'Yes, it happens every time, on both Chrome and Firefox.',
  'Thanks, that worked!',
  'Still seeing it occasionally, but much less often.',
];
const INTERNAL_NOTES = [
  'Looks related to last week\'s release. Checking with the backend team.',
  'Customer is on the enterprise plan, keep them updated proactively.',
  'Refund approved by finance.',
];

async function seed() {
  const ifEmpty = process.argv.includes('--if-empty');
  const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM users');
  if (rows[0].n > 0) {
    if (ifEmpty) {
      console.log('Database already has users, skipping seed.');
      return;
    }
    throw new Error('Database already has data. Run "npm run db:reset" first (development only).');
  }

  // ----- users -----
  const users = {};
  for (const u of USERS) {
    const hash = await bcrypt.hash(u.password, 10);
    const res = await pool.query(
      'INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id, name, email, role',
      [u.name, u.email, hash, u.role],
    );
    users[u.email] = res.rows[0];
  }
  const supervisor = users['supervisor@demo.test'];
  const agents = Object.values(users).filter((u) => u.role === 'agent');

  const now = new Date();
  const categories = Object.keys(TEMPLATES);

  // Replays one ticket's life. `clock` advances through the story; any step that would land in
  // the future is skipped, which naturally leaves recent tickets earlier in their lifecycle.
  async function simulate(createdAt) {
    await tx(async (c) => {
      const category = pick(categories);
      const [subject, description] = pick(TEMPLATES[category]);
      const [requesterName, requesterEmail] = pick(REQUESTERS);
      const priority = pick(['low', 'normal', 'normal', 'normal', 'high', 'high', 'urgent']);
      const recent = now - createdAt < 2 * DAY;
      const assignee = recent && chance(0.35) ? null : pick(agents);

      let t = await svc.createTicket(
        c,
        supervisor,
        {
          subject,
          description,
          requester_name: requesterName,
          requester_email: requesterEmail,
          priority,
          category,
          assignee_id: assignee?.id ?? null,
        },
        createdAt,
      );

      let clock = createdAt.getTime();
      const step = (minMinutes, maxMinutes) => {
        const next = clock + between(minMinutes, maxMinutes) * MIN;
        if (next >= now.getTime() - 2 * MIN) return null;
        clock = next;
        return new Date(clock);
      };
      const reload = () => svc.loadTicket(c, t.id);

      if (!assignee || chance(0.08)) return; // stays New

      let at = step(10, 6 * 60);
      if (!at) return;
      await svc.addReply(c, assignee, await reload(), { body: pick(AGENT_REPLIES) }, at); // New -> Open

      if (chance(0.25)) {
        const other = pick(agents.filter((a) => a.id !== assignee.id));
        if ((at = step(5, 120))) await svc.addCollaborator(c, supervisor, await reload(), other.id, at);
      }
      if (chance(0.35) && (at = step(5, 180))) {
        await svc.addReply(c, assignee, await reload(), { body: pick(INTERNAL_NOTES), internal: true }, at);
      }

      if (chance(0.45)) {
        if (!(at = step(30, 8 * 60))) return;
        await svc.addReply(c, assignee, await reload(), { body: 'Could you share a screenshot and the approximate time this happened?' }, at);
        await svc.changeStatus(c, assignee, await reload(), 'pending', at);
        if (now - createdAt < 10 * DAY && chance(0.4)) return; // customer hasn't answered yet
        if (!(at = step(60, 2 * 24 * 60))) return; // still waiting on the customer
        await svc.addReply(c, assignee, await reload(), { body: pick(CUSTOMER_REPLIES), fromCustomer: true }, at); // Pending -> Open
      }

      if (chance(0.25)) return; // left Open (older ones of these will be breaching)
      if (!(at = step(30, 2 * 24 * 60))) return;
      await svc.changeStatus(c, assignee, await reload(), 'resolved', at);

      if (chance(0.2)) return; // resolved, not yet closed
      if (!(at = step(12 * 60, 3 * 24 * 60))) return;
      await svc.changeStatus(c, supervisor, await reload(), 'closed', at);

      if (chance(0.08) && (at = step(60, 24 * 60))) {
        await svc.archive(c, supervisor, await reload(), at);
      }
    });
  }

  // ~85 tickets spread over the last 9 weeks, weighted towards recent days.
  const TOTAL = 85;
  for (let i = 0; i < TOTAL; i++) {
    const ageDays = Math.pow(rand(), 1.6) * 60;
    await simulate(new Date(now - ageDays * DAY - between(0, 12) * HOUR));
  }

  // ----- a scripted story that shows an acknowledged alert coming back after a reopen -----
  const asha = users['asha@demo.test'];
  await tx(async (c) => {
    const start = new Date(now - 3 * DAY);
    let t = await svc.createTicket(c, supervisor, {
      subject: 'Payments page times out at checkout',
      description: 'Customers report the checkout spinner never finishes. Losing sales.',
      requester_name: 'Isla Brown',
      requester_email: 'isla@acme.example',
      priority: 'urgent',
      category: 'bug',
      assignee_id: asha.id,
    }, start);
    const reload = () => svc.loadTicket(c, t.id);
    await svc.addReply(c, asha, await reload(), { body: 'Investigating now.' }, new Date(start.getTime() + 20 * MIN));
    // Breaches after 60 minutes; Asha acknowledges the breach two hours in.
    await svc.acknowledgeAlert(c, asha, await reload(), new Date(start.getTime() + 2 * HOUR));
    await svc.changeStatus(c, asha, await reload(), 'resolved', new Date(start.getTime() + 5 * HOUR));
    await svc.changeStatus(c, supervisor, await reload(), 'closed', new Date(start.getTime() + 1 * DAY));
    // Customer says it is back; reopened 3 hours ago, so the new cycle has breached again.
    await svc.addReply(c, asha, await reload(), { body: 'Happening again since this morning.', fromCustomer: true }, new Date(now - 3 * HOUR - 5 * MIN));
    await svc.changeStatus(c, asha, await reload(), 'open', new Date(now - 3 * HOUR));
  });

  const counts = await pool.query('SELECT status, COUNT(*)::int AS n FROM tickets GROUP BY status ORDER BY status');
  console.log('Seeded users:', USERS.map((u) => `${u.email} / ${u.password}`).join(', '));
  console.log('Tickets by status:', Object.fromEntries(counts.rows.map((r) => [r.status, r.n])));
}

seed()
  .then(() => pool.end())
  .catch((err) => {
    console.error('Seed failed:', err.message);
    process.exit(1);
  });
