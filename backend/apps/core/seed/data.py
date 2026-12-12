"""Demo data, matching frontend/src/lib/mock/seed.ts so screens look the same on Django."""

PASSWORD = "demo1234"

OWNER = ("Massna Ijaz", "owner@restopulse.pk")

# name, city, business type, phone, manager, manager email, registered days ago, expires in days, status
# Most restaurants joined ~5 months ago so every screen and graph has real history to show.
TENANTS = [
    ("Savory Grill", "Islamabad", "Desi & BBQ Restaurant", "+92 51 2873 440", "Ayesha Siddiqui", "ayesha@savorygrill.pk", 160, 42, "ACTIVE"),
    ("Royal Karahi House", "Lahore", "Karahi & Handi", "+92 42 3571 2290", "Faisal Mehmood", "faisal@royalkarahi.pk", 152, 4, "ACTIVE"),
    ("Chai Adda", "Gujrat", "Café & Fast Food", "+92 53 3525 118", "Hira Naveed", "hira@chaiadda.pk", 138, 69, "ACTIVE"),
    ("Kohsar Café", "Murree", "Café & Grill", "+92 51 3410 776", "Zeeshan Abbasi", "zeeshan@kohsarcafe.pk", 155, 6, "ACTIVE"),
    ("Lahori Tandoor", "Faisalabad", "Tandoor & Breakfast", "+92 41 8732 005", "Kamran Yousaf", "kamran@lahoritandoor.pk", 150, -3, "EXPIRED"),
    ("Saffron Table", "Karachi", "Fine Dining", "+92 21 3587 9014", "Mariam Shaikh", "mariam@saffrontable.pk", 120, 20, "SUSPENDED"),
    ("Charsi Tikka Point", "Rawalpindi", "BBQ & Tikka", "+92 51 5550 312", "Adeel Khan", "adeel@charsitikka.pk", 9, 81, "ACTIVE"),
]

# Per restaurant (same order as TENANTS): floors [(name, seats per table)], menu categories it sells
# (indexes into CATEGORIES), price factor vs Savory Grill, orders per weekday (low, high), weekend boost.
PROFILES = [
    {"floors": [("Ground Floor", [4, 4, 2, 6, 4, 2, 4, 8]), ("Family Hall", [6, 8, 6, 10, 4, 6]), ("Rooftop", [4, 2, 4, 6, 4])],
     "categories": [0, 1, 2, 3, 4, 5], "price": 1.0, "daily": (16, 28), "weekend": 1.4},
    {"floors": [("Main Hall", [4, 4, 6, 6, 8, 4, 4]), ("Family Section", [6, 8, 10, 6])],
     "categories": [0, 1, 3, 4, 5], "price": 0.95, "daily": (14, 26), "weekend": 1.5},
    {"floors": [("Café Floor", [2, 2, 4, 4, 2, 4, 2, 4])],
     "categories": [2, 4, 5], "price": 0.8, "daily": (22, 38), "weekend": 1.3},
    {"floors": [("Valley View", [4, 4, 2, 6, 4]), ("Fireplace Lounge", [2, 4, 4, 6])],
     "categories": [1, 2, 3, 4, 5], "price": 1.1, "daily": (8, 18), "weekend": 1.9},
    {"floors": [("Ground Floor", [4, 6, 4, 4, 8, 6])],
     "categories": [0, 3, 5], "price": 0.85, "daily": (12, 24), "weekend": 1.4},
    {"floors": [("Dining Room", [2, 4, 4, 6, 2, 8]), ("Private Room", [10, 12])],
     "categories": [0, 1, 3, 4, 5], "price": 1.45, "daily": (7, 14), "weekend": 1.6},
    {"floors": [("Ground Floor", [4, 4, 6, 4, 6])],
     "categories": [1, 3, 5], "price": 0.9, "daily": (14, 24), "weekend": 1.5},
]

# Staff names for every restaurant except Savory Grill (which keeps the demo logins below).
FIRST_NAMES = ["Ahmed", "Bilal", "Fahad", "Hassan", "Irfan", "Junaid", "Kashif", "Noman", "Owais", "Rizwan", "Saad", "Tahir",
               "Umer", "Waleed", "Yasir", "Zubair", "Ayesha", "Fatima", "Hina", "Maryam", "Rabia", "Sadia", "Zainab", "Amna"]
LAST_NAMES = ["Khan", "Butt", "Malik", "Chaudhry", "Qureshi", "Sheikh", "Awan", "Raza", "Iqbal", "Hussain", "Mirza", "Abbasi"]

# Savory Grill staff: name, email, role, shift, active
STAFF = [
    ("Ali Raza", "ali@savorygrill.pk", "WAITER", "Evening", True),
    ("Usman Tariq", "usman@savorygrill.pk", "WAITER", "Evening", True),
    ("Sana Javed", "sana@savorygrill.pk", "WAITER", "Morning", True),
    ("Danish Ali", "danish@savorygrill.pk", "WAITER", "Morning", False),
    ("Bilal Ahmed", "bilal@savorygrill.pk", "CASHIER", "Evening", True),
    # Account #14: was "Abdullah" until day 15, then reassigned to Hamza. History keeps "Abdullah".
    ("Hamza Iqbal", "hamza@savorygrill.pk", "CASHIER", "Morning", True),
    ("Main Kitchen Display", "kitchen@savorygrill.pk", "KDS", "", True),
]

FLOORS = [("Ground Floor", [4, 4, 2, 6, 4, 2, 4, 8]), ("Family Hall", [6, 8, 6, 10, 4, 6]), ("Rooftop", [4, 2, 4, 6, 4])]

# key, name, unit, target stock now, reorder threshold, avg cost
INGREDIENTS = [
    ("chicken", "Chicken (bone-in)", "kg", 38.4, 15, 820), ("mutton", "Mutton", "kg", 9.2, 12, 2650),
    ("beef", "Beef undercut", "kg", 6.8, 5, 1850), ("oil", "Cooking oil", "L", 24.5, 10, 545),
    ("ghee", "Desi ghee", "kg", 3.1, 4, 2400), ("tomato", "Tomatoes", "kg", 18.0, 8, 160),
    ("onion", "Onions", "kg", 22.0, 10, 120), ("spice", "Karahi spice mix", "g", 2600, 1500, 2.4),
    ("flour", "Flour (maida)", "kg", 41.0, 20, 140), ("rice", "Basmati rice", "kg", 7.5, 12, 390),
    ("bun", "Burger buns", "pcs", 64, 40, 38), ("potato", "Potatoes (fries cut)", "kg", 14.2, 10, 110),
    ("yogurt", "Yogurt", "kg", 6.0, 5, 260), ("box", "Takeaway box", "pcs", 0, 120, 22),
    ("mint", "Fresh mint", "g", 900, 400, 0.9), ("milk", "Milk", "L", 28, 15, 210),
]

CATEGORIES = ["Karahi & Handi", "BBQ Grill", "Fast Food", "Rice & Breads", "Desserts", "Beverages"]

# category index, name, description, price, prep, 30-day weight, tags, recipe [(ingredient, qty, yield)], trending
MENU = [
    (0, "Mutton Karahi (Full)", "Slow-cooked in desi ghee, green chilli, fresh ginger.", 4800, 28, 84, ["Desi ghee"], [("mutton", 0.75, 0.85), ("ghee", 0.08, 1), ("tomato", 0.35, 1), ("spice", 40, 1)], True),
    (0, "Chicken Karahi (Half)", "Tomato-led karahi finished with julienne ginger.", 1450, 20, 132, ["Spicy"], [("chicken", 0.5, 0.85), ("oil", 0.08, 1), ("tomato", 0.15, 1), ("spice", 20, 1)], True),
    (0, "Chicken White Handi", "Creamy yogurt base, cracked black pepper.", 1650, 22, 58, [], [("chicken", 0.5, 0.85), ("yogurt", 0.2, 1), ("oil", 0.06, 1)], False),
    (0, "Lamb Shank Platter", "Braised lamb shank, saffron rice, burnt garlic.", 4200, 35, 7, ["Chef special"], [("mutton", 0.45, 0.8), ("rice", 0.2, 1), ("ghee", 0.05, 1)], False),
    (1, "BBQ Mixed Platter", "Tikka, malai boti, seekh kebab and grilled onions.", 2400, 25, 61, ["Sharing"], [("chicken", 0.45, 0.85), ("beef", 0.15, 0.85), ("spice", 30, 1), ("onion", 0.15, 1)], True),
    (1, "Malai Boti (10 pcs)", "Cream & cheese marinated chicken, charcoal grilled.", 1350, 18, 77, [], [("chicken", 0.45, 0.8), ("yogurt", 0.1, 1)], False),
    (1, "Beef Seekh Kebab (4)", "Hand-minced beef, coriander, green chilli.", 1250, 15, 49, ["Spicy"], [("beef", 0.25, 0.9), ("onion", 0.08, 1), ("spice", 12, 1)], False),
    (1, "Imported Ribeye Steak", "300g ribeye, pepper sauce, mash.", 3800, 30, 4, ["Imported"], [("beef", 0.35, 0.9), ("potato", 0.2, 1), ("ghee", 0.03, 1)], False),
    (2, "Zinger Crunch Burger", "Double-dredged fillet, house slaw, chilli mayo.", 690, 12, 112, ["Crowd favourite"], [("chicken", 0.18, 0.9), ("bun", 1, 1), ("oil", 0.05, 1)], True),
    (2, "Loaded Masala Fries", "Twice-fried, cheese sauce, chaat masala.", 520, 8, 95, [], [("potato", 0.3, 0.9), ("oil", 0.04, 1)], False),
    (2, "Club Sandwich", "Grilled chicken, egg, cheddar, fries on side.", 750, 10, 11, [], [("chicken", 0.12, 1), ("flour", 0.08, 1), ("potato", 0.12, 1)], False),
    (2, "Chicken Paratha Roll", "Flaky paratha, tikka chunks, mint chutney.", 480, 9, 68, [], [("chicken", 0.14, 0.85), ("flour", 0.1, 1), ("mint", 15, 1)], False),
    (3, "Chicken Biryani", "Sella basmati, aloo bukhara, raita on side.", 650, 6, 104, ["Spicy"], [("rice", 0.22, 1), ("chicken", 0.2, 0.85), ("yogurt", 0.06, 1)], True),
    (3, "Beef Yakhni Pulao", "Aromatic stock-cooked rice, shami kebab.", 720, 6, 36, [], [("rice", 0.22, 1), ("beef", 0.15, 0.85)], False),
    (3, "Roghni Garlic Naan", "Tandoor naan brushed with garlic butter.", 150, 4, 268, ["Veg"], [("flour", 0.12, 1), ("ghee", 0.01, 1)], False),
    (3, "Plain Chicken Soup", "Light clear broth, spring onion.", 450, 7, 6, [], [("chicken", 0.08, 1)], False),
    (4, "Pista Kheer", "Slow-reduced milk, rice, crushed pistachio.", 380, 3, 41, ["Veg"], [("milk", 0.25, 1), ("rice", 0.03, 1)], False),
    (4, "Molten Lava Cake", "Warm chocolate centre, vanilla scoop.", 890, 9, 9, [], [("flour", 0.05, 1), ("milk", 0.05, 1)], False),
    (4, "Matka Kulfi", "Clay-pot kulfi with falooda.", 320, 2, 0, ["Veg"], [("milk", 0.2, 1)], False),
    (5, "Mint Margarita", "Fresh mint, lime, crushed ice.", 350, 3, 121, ["Veg"], [("mint", 20, 1)], False),
    (5, "Doodh Patti Chai", "Strong karak tea, cardamom.", 180, 4, 147, ["Veg"], [("milk", 0.18, 1)], False),
    (5, "Sweet Lassi", "Churned yogurt, a touch of rose.", 290, 3, 38, ["Veg"], [("yogurt", 0.25, 1)], False),
]

LOYALTY = [("03001234567", "Imran Qureshi", 420, 14), ("03215550011", "Nadia Hussain", 180, 6), ("03334447788", "Waqas Butt", 75, 3),
           ("03017778899", "Sara Malik", 260, 9), ("03451239876", "Usama Riaz", 95, 4), ("03128884433", "Mehwish Anwar", 510, 17)]

REFUND_NOTES = {
    "WRONG_ORDER": "Guest ordered white handi, kitchen sent chicken karahi instead.",
    "FOOD_QUALITY": "Naan came out burnt and the guest refused the second basket.",
    "DELAY": "Table waited more than forty minutes for the platter during rush.",
    "RETURNED_DISH": "Steak was overcooked compared to the medium the guest asked for.",
    "BILLING_MISTAKE": "Two extra chai were added to the bill by mistake at checkout.",
}

REVIEW_COMMENTS = [
    (5, "Karahi bohat zabardast thi, service bhi fast thi. Will come again!"),
    (5, "Best biryani in Islamabad, staff was very polite."),
    (4, "Food was great, naan could be a bit softer."),
    (4, "Achi jagah hai family ke liye, rooftop ka view acha hai."),
    (3, "Taste theek tha lekin order aane mein kaafi der lagi."),
    (2, "Steak was overpriced and came out cold."),
    (1, "Waited 45 minutes and the table was not clean. Very disappointed."),
]
