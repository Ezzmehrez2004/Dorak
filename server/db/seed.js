/*
 * DEMO DATA. Every shop, barber, customer, ticket and review below is
 * invented for the course demo. Timestamps are relative to "now" so the
 * queues look live right after seeding.
 * Customer demo accounts use the password demo1234. Each shop owner has
 * their own password: the shop name followed by 123 (listed in the README).
 */
import bcrypt from "bcryptjs";

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const DEMO_PASSWORD = "demo1234";
export const OWNER_PASSWORDS = {
  "01000000011": "SalonElOstaz123",
  "01000000012": "GentlemensCorner123",
  "01000000013": "KasrElShaar123",
};

const shops = [
  ["Salon El Ostaz", "Nasr City", "14 Abbas El Akkad St.", "صالون الأستاذ", "مدينة نصر", "١٤ شارع عباس العقاد", 720, 1440],
  ["Gentlemen's Corner", "Maadi", "Road 9, near the metro", "جنتلمنز كورنر", "المعادي", "شارع ٩، جنب المترو", 780, 1500],
  ["Kasr El Shaar", "Heliopolis", "Baghdad St., Korba", "قصر الشعر", "مصر الجديدة", "شارع بغداد، الكوربة", 660, 1380],
];

const users = [
  ["customer", null, "Demo Customer", "01000000001"],
  ["customer", null, "Nour Hany", "01000000002"],
  ["owner", 1, "Magdy Fawzy", "01000000011"],
  ["owner", 2, "Tarek Selim", "01000000012"],
  ["owner", 3, "Nabil Kamel", "01000000013"],
];

const barbers = [
  [1, "Hassan Fouad", "Skin fades", 12, "حسن فؤاد", "سكين فيد"],
  [1, "Sherif Adel", "Classic scissor cuts", 20, "شريف عادل", "قص كلاسيك بالمقص"],
  [2, "Mido Saber", "Beard sculpting", 7, "ميدو صابر", "تحديد دقن"],
  [2, "Ramy Lotfy", "Textured crops", 4, "رامي لطفي", "قصات تكستشر"],
  [3, "Am Sayed", "Hot towel shaves", 31, "عم سيد", "حلاقة دقن بالفوطة السخنة"],
  [3, "Karim Hosny", "Kids' cuts", 6, "كريم حسني", "قص أطفال"],
  [3, "Youssef Nader", "Skin fades", 2, "يوسف نادر", "سكين فيد"],
];

// Every barber offers the same three services; prices scale with experience.
const serviceTemplates = [
  ["Haircut", 25, 150, "قص شعر"],
  ["Beard trim", 15, 80, "دقن"],
  ["Haircut and beard", 40, 200, "شعر ودقن"],
];

// `client` only needs query(text, params). Tables must be empty.
// `rounds`: how slow the password hashes are; the tests use quick ones.
// `password`: one private password for every account, for a demo site others can open.
export async function seed(client, now = Date.now(), { rounds = 10, password = null } = {}) {
  const at = (minutesAgo) => new Date(now - minutesAgo * MIN);
  const hash = await bcrypt.hash(password || DEMO_PASSWORD, rounds);
  const hashFor = async (role, phone) =>
    !password && role === "owner" && OWNER_PASSWORDS[phone] ? bcrypt.hash(OWNER_PASSWORDS[phone], rounds) : hash;

  for (const s of shops) await client.query("INSERT INTO shops (name, area, address, name_ar, area_ar, address_ar, opens_min, closes_min) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)", s);
  for (const [role, shopId, name, phone] of users) {
    await client.query("INSERT INTO users (role, shop_id, name, phone, password_hash, created_at) VALUES ($1, $2, $3, $4, $5, $6)", [
      role,
      shopId,
      name,
      phone,
      await hashFor(role, phone),
      new Date(now - 30 * DAY),
    ]);
  }
  for (const [shopId, name, specialty, years, nameAr, specialtyAr] of barbers) {
    const { rows } = await client.query("INSERT INTO barbers (shop_id, name, specialty, years, name_ar, specialty_ar) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id", [
      shopId,
      name,
      specialty,
      years,
      nameAr,
      specialtyAr,
    ]);
    const multiplier = years >= 20 ? 1.5 : years >= 7 ? 1.25 : 1;
    for (const [svc, duration, base, svcAr] of serviceTemplates) {
      await client.query("INSERT INTO services (barber_id, name, duration, price, name_ar) VALUES ($1, $2, $3, $4, $5)", [
        rows[0].id,
        svc,
        duration,
        Math.round((base * multiplier) / 10) * 10,
        svcAr,
      ]);
    }
  }

  // Service id for a barber by template index (0 haircut, 1 beard, 2 both).
  const sid = (barberId, t) => (barberId - 1) * 3 + t + 1;
  let fakePhone = 1;
  const entry = async (barberId, t, name, minutesAgo, extra = {}) => {
    const e = {
      userId: null,
      phone: `0100000${String(1000 + fakePhone++).padStart(4, "0")}`,
      type: "walk_in",
      status: "waiting",
      priorityFee: 0,
      startedAt: null,
      finishedAt: null,
      confirmRequestedAt: null,
      confirmedAt: null,
      ...extra,
    };
    const { rows } = await client.query(
      `INSERT INTO queue_entries (barber_id, service_id, user_id, customer_name, phone, type, status, priority_fee,
                                  joined_at, started_at, finished_at, confirm_requested_at, confirmed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
      [barberId, sid(barberId, t), e.userId, name, e.phone, e.type, e.status, e.priorityFee, at(minutesAgo), e.startedAt, e.finishedAt, e.confirmRequestedAt, e.confirmedAt],
    );
    await client.query(
      "INSERT INTO queue_events (entry_id, barber_id, actor, actor_user_id, action, details, created_at) VALUES ($1, $2, 'customer', $3, 'joined', $4, $5)",
      [rows[0].id, barberId, e.userId, JSON.stringify({ type: e.type, priorityFee: e.priorityFee }), at(minutesAgo)],
    );
    // Matching audit events for tickets that already moved on.
    const event = (actor, action, time) =>
      client.query("INSERT INTO queue_events (entry_id, barber_id, actor, action, created_at) VALUES ($1, $2, $3, $4, $5)", [rows[0].id, barberId, actor, action, time]);
    if (e.startedAt) await event("owner", "seated", e.startedAt);
    if (e.status === "served") await event("owner", "served", e.finishedAt);
    if (e.status === "no_show") await event("owner", "no_show", e.finishedAt);
    if (e.confirmRequestedAt) await event("system", "confirm_requested", e.confirmRequestedAt);
    if (e.confirmedAt) await event("customer", "confirmed", e.confirmedAt);
    return rows[0].id;
  };
  const served = (start, end) => ({ status: "served", startedAt: at(start), finishedAt: at(end) });
  const live = (extra = {}) => ({ confirmRequestedAt: at(2), confirmedAt: at(1), ...extra });

  // Finished visits, each with a review below.
  const visits = [
    await entry(1, 0, "Omar Khaled", 600, served(590, 565)),
    await entry(1, 2, "Ziad Tarek", 420, served(410, 370)),
    await entry(2, 0, "Amr Wael", 300, served(295, 270)),
    await entry(3, 1, "Tamer Gamal", 500, served(490, 475)),
    await entry(5, 2, "Hossam Ashraf", 700, served(690, 650)),
    await entry(5, 0, "Mahmoud Fathy", 240, served(230, 205)),
    await entry(6, 0, "Ali Samir", 360, served(350, 325)),
  ];
  // Two recent no-shows for Nour Hany (account 2): her walk-in joining is paused.
  await entry(4, 0, "Nour Hany", 200, { userId: 2, phone: "01000000002", status: "no_show", finishedAt: at(170) });
  await entry(6, 1, "Nour Hany", 3 * 24 * 60, { userId: 2, phone: "01000000002", status: "no_show", finishedAt: at(3 * 24 * 60 - 30) });
  // A served visit without a review for the demo customer: used to demo the review form.
  const demoVisit = await entry(7, 0, "Demo Customer", 90, { userId: 1, phone: "01000000001", ...served(80, 55) });

  // Live queues
  await entry(1, 2, "Mostafa Hany", 35, { status: "in_chair", startedAt: at(12) });
  await entry(1, 0, "Karim Nabil", 28);
  await entry(1, 1, "Youssef Adel", 20);
  await entry(1, 0, "Seif Ramadan", 9, live({ type: "priority", priorityFee: 35 }));
  await entry(1, 2, "Adham Magdy", 4);
  await entry(2, 0, "Ehab Mansour", 15, { status: "in_chair", startedAt: at(5) });
  await entry(2, 1, "Fady Raouf", 6, live());
  await entry(3, 2, "Bassem Ezzat", 22, { status: "in_chair", startedAt: at(18) });
  await entry(3, 0, "Hany Shaker", 14, live());
  // Mido Saber (barber 3) has 2 priority customers waiting: his priority is full.
  await entry(3, 2, "Waleed Saad", 11, live({ type: "priority", priorityFee: 30 }));
  await entry(3, 0, "Islam Fawzy", 3, { type: "priority", priorityFee: 30 });
  await entry(5, 0, "Sameh Labib", 10, { status: "in_chair", startedAt: at(8) });
  await entry(6, 0, "Marwan Ayman", 7, live());
  // Barbers 4 and 7 have nobody waiting: shows the "no wait" and empty states.

  const reviews = [
    [visits[0], 1, "Omar K.", 5, "Cleanest fade I've had. Worth the wait.", 560],
    [visits[1], 1, "Ziad T.", 4, "Great cut, a bit slow on the beard.", 365],
    [visits[2], 2, "Amr W.", 5, "Old-school scissor work. Knows exactly what he's doing.", 265],
    [visits[3], 3, "Tamer G.", 4, "", 470],
    [visits[4], 5, "Hossam A.", 5, "The hot towel shave alone is worth the trip.", 645],
    [visits[5], 5, "Mahmoud F.", 5, "Been coming to him for ten years.", 200],
    [visits[6], 6, "Ali S.", 4, "Patient with my son, good result.", 320, "شريف عادل", "قص كلاسيك بالمقص"],
  ];
  for (const [entryId, barberId, name, rating, comment, minutesAgo] of reviews) {
    await client.query("INSERT INTO reviews (queue_entry_id, barber_id, customer_name, rating, comment, created_at) VALUES ($1, $2, $3, $4, $5, $6)", [
      entryId,
      barberId,
      name,
      rating,
      comment,
      at(minutesAgo),
    ]);
  }
  return { demoVisit };
}
