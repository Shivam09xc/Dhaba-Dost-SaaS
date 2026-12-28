import type { Language } from '@/types/domain';

type DictEntry = { hi: string; en: string };

const DICT = {
  // Brand & Common
  appName: { hi: 'ढाबा दोस्त', en: 'Dhaba Dost' },
  tagline: { hi: 'तेज़ बिल, पक्का हिसाब', en: 'Fast Billing, Simple Hisaab' },
  online: { hi: 'ऑनलाइन', en: 'Online' },
  offline: { hi: 'ऑफलाइन', en: 'Offline' },
  pendingSync: { hi: 'सिंक बाकी', en: 'Pending Sync' },
  syncNow: { hi: 'अभी सिंक करें', en: 'Sync Now' },
  save: { hi: 'सेव करें', en: 'Save' },
  cancel: { hi: 'रद्द करें', en: 'Cancel' },
  close: { hi: 'बंद करें', en: 'Close' },
  add: { hi: 'जोड़ें', en: 'Add' },
  edit: { hi: 'बदलें', en: 'Edit' },
  delete: { hi: 'हटाएं', en: 'Delete' },
  search: { hi: 'खोजें...', en: 'Search...' },
  all: { hi: 'सभी', en: 'All' },
  yes: { hi: 'हाँ', en: 'Yes' },
  no: { hi: 'नहीं', en: 'No' },
  back: { hi: 'पीछे', en: 'Back' },
  next: { hi: 'आगे', en: 'Next' },
  loading: { hi: 'लोड हो रहा है...', en: 'Loading...' },
  veg: { hi: 'शाकाहारी', en: 'Veg' },
  nonVeg: { hi: 'मांसाहारी', en: 'Non-Veg' },

  // Navigation
  navHome: { hi: 'होम', en: 'Home' },
  navTables: { hi: 'टेबल', en: 'Tables' },
  navKitchen: { hi: 'किचन', en: 'Kitchen' },
  navBills: { hi: 'बिल', en: 'Bills' },
  navMenu: { hi: 'मेनू', en: 'Menu' },
  navReports: { hi: 'हिसाब', en: 'Reports' },
  navMore: { hi: 'और', en: 'More' },

  // Login & Roles
  selectStaff: { hi: 'अपना नाम चुनें', en: 'Select Staff' },
  enterPin: { hi: '4 अंकों का PIN डालें', en: 'Enter 4-digit PIN' },
  login: { hi: 'लॉगिन करें', en: 'Login' },
  logout: { hi: 'लॉगआउट', en: 'Logout' },
  wrongPin: { hi: 'गलत PIN! फिर से कोशिश करें', en: 'Wrong PIN! Try again' },
  accountLocked: { hi: 'बहुत बार गलत PIN। 1 मिनट बाद कोशिश करें।', en: 'Too many wrong attempts. Try again in 1 min.' },
  roleOwner: { hi: 'मालिक', en: 'Owner' },
  roleCashier: { hi: 'कैशियर', en: 'Cashier' },
  roleWaiter: { hi: 'वेटर', en: 'Waiter' },
  roleKitchen: { hi: 'किचन', en: 'Kitchen' },
  continueWithGoogle: { hi: 'Google से जारी रखें', en: 'Continue with Google' },
  emailOtpLogin: { hi: 'ईमेल OTP से लॉगिन', en: 'Email OTP Backup' },
  sendOtp: { hi: 'OTP भेजें', en: 'Send OTP' },
  verifyOtp: { hi: 'OTP सत्यापित करें', en: 'Verify OTP' },
  staffPinTab: { hi: 'स्टाफ PIN (शेयर डिवाइस)', en: 'Staff PIN (Shared Device)' },
  ownerCloudTab: { hi: 'मालिक लॉगिन', en: 'Owner Login' },
  completeProfile: { hi: 'अपना ढाबा प्रोफ़ाइल पूरा करें', en: 'Complete Your Dhaba Profile' },
  privacyConsent: { hi: 'मैं गोपनीयता नीति (Privacy Policy) से सहमत हूँ।', en: 'I agree to the Privacy Policy.' },
  screenLock: { hi: 'स्क्रीन लॉक', en: 'Screen Lock' },
  unlockApp: { hi: 'अनलॉक करें', en: 'Unlock' },
  forgotPinRecover: { hi: 'PIN भूल गए? अकाउंट से रीसेट करें', en: 'Forgot PIN? Recover via Login' },

  // Home
  todaySales: { hi: 'आज की बिक्री', en: "Today's Sales" },
  openTables: { hi: 'चालू टेबल', en: 'Open Tables' },
  pendingKots: { hi: 'बाकी KOT', en: 'Pending KOTs' },
  billsToday: { hi: 'आज के बिल', en: 'Bills Today' },
  newOrder: { hi: 'नया ऑर्डर', en: 'New Order' },
  newParcel: { hi: 'नया पार्सल', en: 'New Parcel' },
  quickActions: { hi: 'सीधे काम', en: 'Quick Actions' },
  recentBills: { hi: 'ताज़ा बिल', en: 'Recent Bills' },

  // Tables
  tableFree: { hi: 'खाली', en: 'Free' },
  tableOccupied: { hi: 'चालू', en: 'Occupied' },
  tableBillPending: { hi: 'बिल बाकी', en: 'Bill Pending' },
  parcelOrder: { hi: 'पार्सल ऑर्डर', en: 'Parcel Order' },
  addTable: { hi: 'टेबल जोड़ें', en: 'Add Table' },

  // Order & Cart
  sendKot: { hi: 'KOT भेजें', en: 'Send KOT' },
  makeBill: { hi: 'बिल बनाएं', en: 'Make Bill' },
  itemsInCart: { hi: 'आइटम', en: 'Items' },
  addNote: { hi: 'नोट लिखें (कम तीखा...)', en: 'Add note (less spicy...)' },
  noItemsFound: { hi: 'कोई आइटम नहीं मिला', en: 'No items found' },
  soldOut: { hi: 'खत्म', en: 'Sold Out' },
  available: { hi: 'उपलब्ध', en: 'Available' },
  alreadySent: { hi: 'किचन भेजा गया', en: 'Sent to Kitchen' },
  unsentItems: { hi: 'नए आइटम (KOT बाकी)', en: 'New items (KOT pending)' },

  // Kitchen
  kotNew: { hi: 'नया', en: 'New' },
  kotCooking: { hi: 'बन रहा है', en: 'Cooking' },
  kotReady: { hi: 'तैयार', en: 'Ready' },
  kotServed: { hi: 'दिया गया', en: 'Served' },
  soundOn: { hi: 'आवाज़ चालू', en: 'Sound On' },
  soundOff: { hi: 'आवाज़ बंद', en: 'Sound Off' },
  noActiveKots: { hi: 'किचन में कोई बाकी ऑर्डर नहीं', en: 'No active orders in kitchen' },

  // Payment & Billing
  subtotal: { hi: 'कुल (बिना टैक्स)', en: 'Subtotal' },
  discount: { hi: 'छूट (Discount)', en: 'Discount' },
  cgst: { hi: 'CGST', en: 'CGST' },
  sgst: { hi: 'SGST', en: 'SGST' },
  roundOff: { hi: 'राउंड ऑफ', en: 'Round Off' },
  grandTotal: { hi: 'कुल बिल', en: 'Grand Total' },
  cash: { hi: 'नकद', en: 'Cash' },
  upi: { hi: 'UPI QR', en: 'UPI QR' },
  card: { hi: 'कार्ड', en: 'Card' },
  udhaar: { hi: 'उधार (खाता)', en: 'Udhaar (Khata)' },
  splitPayment: { hi: 'दो तरीके से पेमेंट', en: 'Split Payment' },
  cashReceived: { hi: 'ग्राहक से मिला कैश', en: 'Cash Received' },
  changeToReturn: { hi: 'वापस देना है', en: 'Change to Return' },
  paymentDone: { hi: 'पैसा मिला — बिल पक्का करें', en: 'Payment Received — Finalise Bill' },
  printReceipt: { hi: 'रसीद प्रिंट करें', en: 'Print Receipt' },
  whatsappShare: { hi: 'WhatsApp पर भेजें', en: 'Share on WhatsApp' },
  billCancelled: { hi: 'रद्द', en: 'Cancelled' },
  billFinal: { hi: 'पक्का', en: 'Final' },
  cancelBillReason: { hi: 'बिल रद्द करने का कारण लिखें', en: 'Reason for cancelling bill' },

  // More / Hub
  khata: { hi: 'उधार खाता', en: 'Khata' },
  expenses: { hi: 'खर्चा', en: 'Expenses' },
  stock: { hi: 'स्टॉक', en: 'Stock' },
  settings: { hi: 'सेटिंग्स', en: 'Settings' },
  subscription: { hi: 'प्लान व बिलिंग', en: 'Plans & Billing' },
  dayClosing: { hi: 'दिन बंद करें (गल्ला मिलान)', en: 'Day Closing (Cash Tally)' },
  exportCsv: { hi: 'CSV डाउनलोड', en: 'Export CSV' },
  lowStock: { hi: 'कम स्टॉक', en: 'Low Stock' },
} satisfies Record<string, DictEntry>;

export type TranslationKey = keyof typeof DICT;

export function t(key: TranslationKey, lang: Language): string {
  return DICT[key][lang];
}

export function itemLabel(item: { name: string; name_hi: string }, lang: Language): string {
  if (lang === 'hi' && item.name_hi.trim()) return item.name_hi;
  return item.name;
}
