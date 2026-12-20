// VELCOR seed — idempotent demo/development data (clearly separated from
// production use: production starts empty and is populated through the API).
import bcrypt from 'bcryptjs';
import { q, one } from './db.js';

const MODULES = {
  bakery:   ['orders','products','customers','payments','reports','settings'],
  restaurant:['orders','menu','customers','payments','reports','settings'],
  retail:   ['orders','products','customers','payments','reports','settings'],
  services: ['bookings','customers','payments','reports','settings'],
  logistics:['bookings','orders','customers','payments','reports','settings'],
};

const CLIENTS = [
  ['Velcor Bakery',       'bakery.velcor.com',      'Bakery',    'Growth',  'Active',   'bakery',   'Cynthia Wanjiku', 'cynthia@bakery.velcor.com'],
  ['Velcor Restaurant',   'restaurant.velcor.com',  'Restaurant','Scale',   'Active',   'restaurant','Peter Kamau',     'peter@restaurant.velcor.com'],
  ['Velcor Travels',      'travels.velcor.com',     'Travel',    'Starter', 'Active',   'services', 'Aisha Said',      'aisha@travels.velcor.com'],
  ['Velcor Shop',         'shop.velcor.com',        'Retail',    'Growth',  'Active',   'retail',   'John Otieno',     'john@shop.velcor.com'],
  ['EventTracker',        'eventtracker.com',       'Events',    'Scale',   'Active',   'services', 'Mary Njeri',      'mary@eventtracker.com'],
  ['Velcor Fitness',      'fitness.velcor.com',     'Fitness',   'Starter', 'Active',   'services', 'Eric Mutiso',     'eric@fitness.velcor.com'],
  ['Velcor Pharmacy',     'pharmacy.velcor.com',    'Pharmacy',  'Growth',  'Active',   'retail',   'Grace Atieno',    'grace@pharmacy.velcor.com'],
  ['Velcor Salon',        'salon.velcor.com',       'Beauty',    'Starter', 'Active',   'services', 'Faith Chebet',    'faith@salon.velcor.com'],
  ['Velcor Logistics',    'logistics.velcor.com',   'Logistics', 'Scale',   'Active',   'logistics','Daniel Kiptoo',   'daniel@logistics.velcor.com'],
  ['Velcor Academy',      'academy.velcor.com',     'Education', 'Growth',  'Active',   'services', 'Sarah Adhiambo',  'sarah@academy.velcor.com'],
  ['Velcor Real Estate',  'realestate.velcor.com',  'Real Estate','Starter','Pending',  'services', 'Michael Ochieng', 'michael@realestate.velcor.com'],
  ['Velcor Café',         'cafe.velcor.com',        'Café',      'Starter', 'Suspended','restaurant','Lucy Wambui',    'lucy@cafe.velcor.com'],
];

const STATUSES = ['Pending','Confirmed','Processing','Ready for Pickup','Out for Delivery','Completed','Cancelled'];

function daysAgo(n, h = 10) {
  const d = new Date(Date.now() - n * 86400000);
  d.setHours(h, (n * 13) % 60, 0, 0);
  return d;
}

export async function seed() {
  const existing = await one('SELECT COUNT(*)::int AS c FROM users');
  if (existing.c > 0) return { seeded: false };

  // --- clients ---
  const clientIds = [];
  for (const [name, domain, type, plan, status, modKey, ownerName, ownerEmail] of CLIENTS) {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const c = (await q(
      `INSERT INTO clients (name, slug, domain, business_type, plan, status, modules, contact_email, phone, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [name, slug, domain, type, plan, status, JSON.stringify(MODULES[modKey]), ownerEmail, '+2547' + String(100000 + clientIds.length * 7331), daysAgo(30 - clientIds.length * 2)]
    ))[0];
    clientIds.push(c.id);
    await q('INSERT INTO websites (client_id, name, domain, status, visitors, revenue, growth, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [c.id, name, domain, status === 'Suspended' ? 'Suspended' : (status === 'Pending' ? 'Pending' : 'Online'),
       8500 - clientIds.length * 260, 120000 + (12 - clientIds.length) * 8000, [22,19,15,12,9,8,7,6,5,4,0,-3][clientIds.length - 1], daysAgo(28)]);
    await q('INSERT INTO subscriptions (client_id, plan, status, amount, started_at, expires_at) VALUES ($1,$2,$3,$4,$5,$6)',
      [c.id, plan, status === 'Suspended' ? 'Suspended' : (status === 'Pending' ? 'Trial' : 'Active'),
       plan === 'Scale' ? 25000 : plan === 'Growth' ? 12500 : 5000, daysAgo(30 - clientIds.length * 2), daysAgo(-60)]);
  }

  // --- users ---
  const pw = (p) => bcrypt.hashSync(p, 10);
  const USERS = [
    ['admin@velcor.com',   'Admin@123',  'Waren Kyle',   'SUPER_ADMIN',  null,     '["*"]'],
    ['staff@velcor.com',   'Staff@123',  'Amina Otieno', 'VELCOR_STAFF', null,     '["clients:view","clients:suspend","logs:view","orders:view","products:view","customers:view","payments:view","bookings:view","reports:view"]'],
    ['bakery@velcor.com',  'Client@123', 'Cynthia Wanjiku','CLIENT_OWNER', clientIds[0], '["*"]'],
    ['shop@velcor.com',    'Client@123', 'John Otieno',  'CLIENT_OWNER', clientIds[3], '["*"]'],
    ['restaurant@velcor.com','Client@123','Peter Kamau', 'CLIENT_OWNER', clientIds[1], '["*"]'],
    ['travels@velcor.com', 'Client@123', 'Aisha Said',   'CLIENT_OWNER', clientIds[2], '["*"]'],
    ['events@velcor.com',  'Client@123', 'Mary Njeri',   'CLIENT_OWNER', clientIds[4], '["*"]'],
    ['bakerystaff@velcor.com','Client@123','Kevin Mwangi','CLIENT_STAFF', clientIds[0], '["orders:view","orders:update","products:view"]'],
  ];
  for (const [email, password, name, role, cid, perms] of USERS) {
    await q('INSERT INTO users (email, password_hash, name, role, client_id, permissions, last_login) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [email, pw(password), name, role, cid, perms, daysAgo(1, 9)]);
  }

  // --- categories + products ---
  const PRODUCT_SETS = {
    bakery:  [['Sourdough Loaf','BK-001',450,'Breads'],['Chocolate Cake','BK-002',1850,'Cakes'],['Croissant','BK-003',180,'Pastries'],['Birthday Cake (1kg)','BK-004',2500,'Cakes'],['Brown Bread','BK-005',380,'Breads']],
    restaurant:[['Nyama Choma Platter','RC-001',1200,'Grill'],['Pilau Rice','RC-002',450,'Mains'],['Beef Stew','RC-003',650,'Mains'],['Fresh Juice','RC-004',220,'Drinks'],['Chapati (2pc)','RC-005',120,'Sides']],
    retail:  [['Smartphone Case','SH-001',850,'Accessories'],['Wireless Earbuds','SH-002',3200,'Electronics'],['T-Shirt (Cotton)','SH-003',750,'Apparel'],['Backpack','SH-004',2100,'Bags'],['Power Bank 10000mAh','SH-005',2800,'Electronics']],
  };
  let skuSeq = 0;
  for (let i = 0; i < clientIds.length; i++) {
    const cid = clientIds[i];
    const modKey = CLIENTS[i][5]; // bakery | restaurant | retail | services | logistics
    const setKey = modKey === 'bakery' ? 'bakery' : modKey === 'restaurant' ? 'restaurant' : 'retail';
    const mods = MODULES[modKey];
    if (!mods.includes('products') && !mods.includes('menu')) continue;
    const cats = [...new Set(PRODUCT_SETS[setKey].map(p => p[3]))];
    const catIds = {};
    for (const cn of cats) {
      const r = (await q('INSERT INTO categories (client_id, name) VALUES ($1,$2) RETURNING id', [cid, cn]))[0];
      catIds[cn] = r.id;
    }
    for (const [name, sku, price, cat] of PRODUCT_SETS[setKey]) {
      skuSeq++;
      await q(`INSERT INTO products (client_id, name, sku, price, stock, category, status, description, available, category_id, created_at)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [cid, name, sku, price, 5 + (skuSeq * 7) % 40, cat, skuSeq % 9 === 0 ? 'Low Stock' : 'Active',
         `${name} — freshly prepared by ${CLIENTS[i][0]}.`, skuSeq % 7 !== 0, catIds[cat], daysAgo(20 - (skuSeq % 15))]);
    }
  }

  // --- customers ---
  const FIRST = ['Grace','Brian','Lydia','Samuel','Esther','Kevin','Mercy','Collins','Naomi','Victor','Diana','Felix','Joyce','Oscar','Ruth'];
  const LAST = ['Mwangi','Otieno','Njoroge','Kiplagat','Achieng','Mutua','Wanjala','Chebet','Maina','Ouma'];
  let custSeq = 0;
  const customerIdsByClient = {};
  for (let i = 0; i < clientIds.length; i++) {
    const cid = clientIds[i];
    customerIdsByClient[cid] = [];
    const n = 2 + (i % 3); // 2-4 customers per client
    for (let k = 0; k < n; k++) {
      custSeq++;
      const name = `${FIRST[custSeq % FIRST.length]} ${LAST[custSeq % LAST.length]}`;
      const email = `${FIRST[custSeq % FIRST.length].toLowerCase()}.${LAST[custSeq % LAST.length].toLowerCase()}${custSeq}@mail.com`;
      const r = (await q('INSERT INTO customers (client_id, name, email, phone, created_at) VALUES ($1,$2,$3,$4,$5) RETURNING id',
        [cid, name, email, '+2547' + String(20000000 + custSeq * 917), daysAgo(25 - (custSeq % 20))]))[0];
      customerIdsByClient[cid].push({ id: r.id, name, email });
    }
  }

  // --- orders (real history across the last 30 days, all statuses, both fulfillment types) ---
  let ordSeq = 0;
  const MENU = {
    bakery:  [['Sourdough Loaf',450],['Chocolate Cake',1850],['Croissant',180]],
    restaurant:[['Nyama Choma Platter',1200],['Pilau Rice',450],['Fresh Juice',220]],
    retail:  [['Wireless Earbuds',3200],['T-Shirt (Cotton)',750],['Power Bank 10000mAh',2800]],
    generic: [['Service Package',5000],['Consultation',2500],['Support Plan',1500]],
  };
  const ORDER_LOG = [];
  for (let i = 0; i < clientIds.length; i++) {
    const cid = clientIds[i];
    const modKey = CLIENTS[i][5];
    const mods = MODULES[modKey];
    if (!mods.includes('orders')) continue;
    const setKey = modKey === 'bakery' ? 'bakery' : modKey === 'restaurant' ? 'restaurant' : modKey === 'retail' ? 'retail' : 'generic';
    // Prefer the client's real product catalog for order items (links product_id)
    const prods = await q('SELECT id, name, price FROM products WHERE client_id = $1 ORDER BY id', [cid]);
    const itemsPool = prods.length ? prods.map(p => ({ id: p.id, name: p.name, price: p.price })) : MENU[setKey].map(([name, price]) => ({ id: null, name, price }));
    const customers = customerIdsByClient[cid] || [];
    const count = 4 + (i % 3);
    for (let k = 0; k < count; k++) {
      ordSeq++;
      const status = STATUSES[(ordSeq * 3 + k) % STATUSES.length];
      const fulfillment = ordSeq % 3 === 0 ? 'delivery' : 'pickup';
      const nItems = 1 + (ordSeq % 3);
      const items = [];
      let total = 0;
      for (let m = 0; m < nItems; m++) {
        const it = itemsPool[(ordSeq + m) % itemsPool.length];
        const qty = 1 + ((ordSeq + m) % 2);
        items.push({ name: it.name, qty, price: it.price, product_id: it.id });
        total += qty * it.price;
      }
      const created = daysAgo((ordSeq * 7) % 30, 9 + (ordSeq % 9));
      const cust = customers.length ? customers[ordSeq % customers.length] : null;
      const ref = 'EVT-' + String(7000 + ordSeq);
      const o = (await q(
        `INSERT INTO orders (client_id, ref, customer_name, customer_email, items, total, status, fulfillment, address, customer_id, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        [cid, ref, cust ? cust.name : `${FIRST[ordSeq % FIRST.length]} ${LAST[ordSeq % LAST.length]}`, cust ? cust.email : '',
         JSON.stringify(items), total, status, fulfillment,
         fulfillment === 'delivery' ? `${10 + ordSeq % 40} Nairobi Lane, Nairobi` : '',
         cust ? cust.id : null, created]))[0];
      for (const it of items) {
        await q('INSERT INTO order_items (order_id, product_id, name, qty, price) VALUES ($1,$2,$3,$4,$5)',
          [o.id, it.product_id, it.name, it.qty, it.price]);
      }
      // history: creation + progression
      await q('INSERT INTO order_events (order_id, from_status, to_status, note, created_at) VALUES ($1,NULL,$2,$3,$4)',
        [o.id, 'Pending', 'Order placed', created]);
      const idx = STATUSES.indexOf(status);
      if (idx > 0) {
        await q('INSERT INTO order_events (order_id, from_status, to_status, note, created_at) VALUES ($1,$2,$3,$4,$5)',
          [o.id, 'Pending', status, `Status set to ${status}`, new Date(created.getTime() + 3600000 * (idx + 1))]);
      }
      if (status === 'Completed' || status === 'Cancelled') {
        if (cust) {
          await q('UPDATE customers SET orders_count = orders_count + 1' + (status === 'Completed' ? ', total_spent = total_spent + $2' : '') + ' WHERE id = $1',
            status === 'Completed' ? [cust.id, total] : [cust.id]);
        }
      }
      if (status === 'Completed') {
        await q(`INSERT INTO payments (client_id, order_id, amount, method, status, transaction_ref, refund_status, gateway, created_at)
                 VALUES ($1,$2,$3,$4,'Paid',$5,'none','Manual',$6)`,
          [cid, o.id, total, ordSeq % 2 ? 'M-Pesa' : 'Card', 'MAN-' + String(50000 + ordSeq), created]);
      }
      ORDER_LOG.push(o.id);
    }
  }

  // --- a couple of refunds for refund tracking ---
  const paid = await q(`SELECT p.id, p.client_id, p.amount FROM payments p WHERE p.status='Paid' ORDER BY p.id LIMIT 2`);
  for (const p of paid) {
    await q(`UPDATE payments SET refund_status='refunded' WHERE id=$1`, [p.id]);
  }

  // --- bookings (service businesses) ---
  const SERVICES = ['Consultation','Installation','Maintenance','Training Session','Site Visit'];
  let bkSeq = 0;
  for (let i = 0; i < clientIds.length; i++) {
    const cid = clientIds[i];
    const type = CLIENTS[i][2];
    if (!['Travel','Events','Fitness','Beauty','Logistics','Education','Real Estate'].includes(type)) continue;
    for (let k = 0; k < 3; k++) {
      bkSeq++;
      const customers = customerIdsByClient[cid] || [];
      const cust = customers.length ? customers[bkSeq % customers.length] : null;
      await q(`INSERT INTO bookings (client_id, customer_name, customer_contact, service, scheduled_at, status, notes, created_at)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [cid, cust ? cust.name : `${FIRST[bkSeq % FIRST.length]} ${LAST[bkSeq % LAST.length]}`,
         cust ? cust.email : '', SERVICES[bkSeq % SERVICES.length],
         new Date(Date.now() + ((bkSeq % 7) - 2) * 86400000), ['Pending','Confirmed','Completed','Cancelled'][bkSeq % 4],
         '', daysAgo(10 - (bkSeq % 8))]);
    }
  }

  // --- notifications + audit + settings ---
  const adminId = (await one("SELECT id FROM users WHERE email='admin@velcor.com'")).id;
  await q('INSERT INTO notifications (user_id, title, message) VALUES ($1,$2,$3)', [adminId, 'New client registered', 'Velcor Shop joined VELCOR Admin System']);
  await q('INSERT INTO notifications (user_id, title, message) VALUES ($1,$2,$3)', [adminId, 'Payment received', 'KSh 12,500 recorded for Velcor Bakery']);
  await q('INSERT INTO notifications (user_id, title, message) VALUES ($1,$2,$3)', [adminId, 'System health', 'All services operational']);
  const AUDIT = [
    ['CLIENT_CREATED', 'Velcor Café created'],
    ['ORDER_STATUS', 'Order EVT-7003 → Completed'],
    ['PAYMENT_RECORDED', 'KSh 12,500 recorded'],
    ['STAFF_CREATED', 'Kevin Mwangi (CLIENT_STAFF) created'],
    ['LOGIN', 'Waren Kyle signed in'],
    ['CLIENT_SUSPENDED', 'Velcor Café suspended'],
  ];
  for (let i = 0; i < AUDIT.length; i++) {
    await q('INSERT INTO audit_logs (user_id, client_id, action, details, ip, created_at) VALUES ($1,$2,$3,$4,$5,$6)',
      [adminId, null, AUDIT[i][0], AUDIT[i][1], '127.0.0.1', daysAgo(Math.floor(i / 2), 8 + i)]);
  }
  const SETTINGS = [['system_name','VELCOR Admin System'],['support_email','support@velcor.com'],['maintenance_mode','off'],['session_hours','8'],['payment_gateway','disabled']];
  for (const [k, v] of SETTINGS) {
    await q('INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO NOTHING', [k, v]);
  }
  return { seeded: true };
}
