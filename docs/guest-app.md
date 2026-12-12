# Guest app: owner's guide

The guest app is a small website for guests staying at Savera, opened from a private link. It works in English, Bengali and Hindi (guests switch at the top) and is built for phones.

Guests can:

- see their booking;
- do online check-in;
- order food to the room bill;
- book celebrations, room extras (like a room heater for chosen nights) and cabs;
- send housekeeping and maintenance requests;
- explore nearby places;
- see their bill and print it;
- leave feedback.

It does not take payments and never sends messages by itself. Staff press send.

## 1. Before you switch it on

1. **Run the migration** on the live database: `supabase/migrations/20261210000000_guest_app.sql`. It is safe to run twice. It adds four private tables:
   - `pms.stay_links`
   - `pms.service_requests`
   - `pms.guest_feedback`
   - `pms.guest_registrations`
2. **Environment variables.** Both are optional.
   - `GOOGLE_MAPS_EMBED_KEY`: shows a map on each Explore place. Without it, guests see a plain location card and an "Open in Maps" button. In Google Cloud, restrict the key to the Maps Embed API and to your website's address.
   - `OPEN_METEO_API_KEY`: the weather on Home uses Open-Meteo. Their free tier is for non-commercial use. For a business, buy their commercial plan and set this key. It switches to their paid address automatically.
3. **Fill in Website Settings → Guest app** (see section 5). At least do these:
   - add the **Wi-Fi** details (admins only);
   - add your **house rules**;
   - add the **Google review link**;
   - add the **weather location**;
   - add the **ID note** (why you collect IDs, who sees them, how long you keep them);
   - **publish some Explore places**. The ten starter places are unpublished drafts with names only.

## 2. Giving a guest their link

Open the booking on the Front Desk chart. The drawer has a **Guest app** panel:

- **Copy** or **WhatsApp**: copies the link, or opens WhatsApp with a ready message. You press send.
- **New link**: makes a fresh link and stops the old one working, for example if it went to the wrong person.
- **Turn off**: stops the link and signs out anyone using it.

The link works until 14 days after check-out. Only a scrambled copy of it is stored, so the drawer can't show an old link again. Use **New link** if a guest loses it.

The old ways in still work: the room QR code and the guest sign-in page both now open the guest app.

## 3. What guests can do, and when

| | Before arrival | Arrival day | Checked in | After departure |
|---|---|---|---|---|
| Booking, house rules, contact | ✓ | ✓ | ✓ | ✓ |
| Online check-in | ✓ | ✓ | ✓ | – |
| Wi-Fi | – | ✓ | ✓ | – |
| Celebrations, station pickup | ✓ | ✓ | ✓ | – |
| Browse the menu | ✓ | ✓ | ✓ | – |
| Food to the room, other cabs | – | – | ✓ | – |
| Requests (housekeeping etc.) | – | – | ✓ | – |
| Feedback | – | – | ✓ | ✓ |
| My Stay (orders and bill) | ✓ | ✓ | ✓ | read-only |

- A booking on **hold** shows the booking but no add-ons.
- **Cancelled** bookings, and bookings whose dates passed without check-in, show a short message instead.
- Checking a guest in at the desk is what unlocks the "Checked in" column. Online check-in does not change the booking status.

## 4. Everyday work for staff

### Food, add-ons and cabs
These arrive exactly like orders from the old guest portal:

- They appear in **Orders & Concierge** and on the room bill as *awaiting confirmation*.
- They don't count towards the bill until a manager approves them.
- Kitchen hours (if you turn them on) stop orders outside opening times. A dish outside its serving time shows "Available 7:30–10:30".

### Requests
**Ops & Expenses → Guest requests** (an alert also pops up). For each request:

- **Start** → **Done**, or
- **Decline** with a reason. The guest sees the reason.

Requests are free and never go on the bill. A booking can have at most 10 open at once.

### Online check-in
In the booking drawer and on the Check-in screen you see each guest's registration and document photos:

- **Verify**: marks a registration as checked. It does not check the guest in.
- **Reopen**: lets the guest edit it again.
- **Show numbers**: passport and visa numbers are hidden everywhere else. Each reveal is recorded in the audit log.
- **Use the ID photos from online check-in**: on the Check-in screen, fills in the lead guest's ID so you don't have to photograph it again.

Foreign guests give the details you need for **Form C**. You still file Form C yourself.

### Feedback
- A rating of 3 stars or less raises an alert for admins.
- Read all feedback under **Website Settings → Guest app → Feedback**.
- Every guest gets the same "Share your experience on Google" button after leaving feedback, whatever their rating. Google does not allow asking only happy guests.

### Printing bills
**Print bill** is in the booking drawer and at checkout:

- **Choose what to include:** Room, Food, Transfers, Rentals, Celebrations & add-ons, Other.
- **Groups:** for a group, tick **Combine all rooms**.
- **Bill to:** add a company name if needed.
- **Format:** **A4 invoice** or **80 mm receipt**. For a PDF, choose "Save as PDF" in the print dialog.
- **The figures** come straight from the folio. Discount, GST and payments are split across sections the same way as the room and services bills. Payments go to the room first, then services. Every section together always equals the folio.
- **Items awaiting confirmation** can be listed but are never added to the total.

Guests can print the same bills from **My Stay → Bill**.

## 5. Settings (Website Settings → Guest app)

- **Look & Home**:
  - the hero photo (your own photo only);
  - the quick-action buttons: label, icon, what they open, and the stages of the stay they show in. Built-in buttons take their link from your settings when left empty.
- **House rules & ID note**: rule sections (a blank line starts a new paragraph, `- ` makes a bullet, `**bold**`) and the ID note shown before guests submit online check-in.
- **Weather & links**: the property's location for weather; Google review, Instagram, Facebook, Tripadvisor and website links.
- **Explore places**: name, category, your own photos, description, location (paste "27.04, 88.26" from Google Maps), distance from Savera, best time, published, order.
- **Requests**: switch items on or off, rename them, add your own. Built-in items are translated; your own wording is shown as typed.
- **Kitchen hours**: opening times per day and serving times per menu category. While switched off, guests can order any time.
- **Wi-Fi** (admins only): networks and passwords. Guests see them from arrival day.
- **Feedback**: recent ratings and comments.

**Dine-in Menu & Add-ons → Add-ons** is the catalogue of paid extras: celebrations, room extras (the room heater at ₹400 per night), experiences and anything else. For each one:

- name, type, price and how it is charged (per item, night, person, day or hour);
- images, description and terms;
- a crossed-out original price (display only: the guest pays the catalogue price);
- time slots (not for per-night items), notice needed and most per booking;
- **Published** (offered at all) and **Guests can book it** (off = desk only).

Guests pick the nights for a per-night item; a manager approves it like a food order. The desk adds any published add-on from **Add to bill → Add-on** (for per-night items, enter the nights). The server always charges the catalogue price.

**Dine-in Menu & Add-ons → Guest app: cabs** controls how cabs appear in the app:

- images, description, terms, time slots and lead time;
- published, and the order they appear in;
- which day each transfer route can be booked for (pickups on arrival day, drops on departure day).

Prices and routes stay where they are.

## 6. Privacy and safety

- Stay links are stored only as a scrambled copy. They are never written to the app's own logs, and pages behind them tell browsers not to pass the address on. Your hosting provider's request logs may still record visited addresses.
- ID photos go to private storage that only admins, managers and that stay's guest can open. Passport and visa numbers are masked except for the audited **Show numbers**.
- Every change made through the app is recorded in the audit log. Wi-Fi passwords are never written there.

## 7. Checking it works (developers)

```
npm run lint && npm run typecheck && npm test && npm run build
npm run check:pricing                      # needs the site running
npm run test:integration                   # needs TEST_* variables; local or staging only
npm run screenshots:guest-app              # every tab at 360 and 430 px wide; fails on sideways scrolling
```

The integration tests and the screenshot script create test rooms and bookings. Never point them at the live site.
