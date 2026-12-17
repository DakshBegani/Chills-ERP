/**
 * The screens field staff use all day, in both languages they might want.
 *
 * Hindi is written the way the team actually speaks: Devanagari script, but the
 * trade words stay the English ones they already know, transliterated — ऑर्डर,
 * not आदेश; स्टॉक, not भंडार; बिल, not बीजक. Abbreviations and codes keep Latin
 * letters (QR, UPI, UTR, KM, ₹), because that is how they appear on stickers,
 * phones and printouts.
 *
 * Office and admin screens (settings, analytics, price lists) are English only
 * — they are used by the owner and back office, not on the road.
 *
 * Both dictionaries must carry the same keys: `Labels` is derived from the
 * English one, so a key missing from Hindi is a type error, not a blank label.
 */

const en = {
  // Dashboard
  hello: "Hello",
  startDay: "Start your day",
  startDayHint: "Enter the odometer reading and take a photo of the meter",
  enterCounter: "Enter counter",
  enterCounterHint: "Scan or search the counter you are standing at",
  counterProgress: (done: number, withOrder: number) => `${done} done · ${withOrder} with an order`,
  dayClosed: "Day closed",
  dayClosedHint: (counters: number, orders: number) => `${counters} counters · ${orders} orders · see your day report`,
  dayStartedAt: (time: string) => `Day started at ${time}`,
  closedByMistake: "Closed by mistake?",
  reopenDay: "Reopen the day",
  reopening: "Reopening…",

  // Dashboard actions and counters
  deliverOrders: "Deliver Orders",
  loadStock: "Load Stock",
  closeDay: "Close the day",
  myDailyReport: "My Daily Report",
  countersVisited: "Counters visited",
  ordersTaken: "Orders taken",
  invoicesMade: "Invoices made",
  noOrder: "No order",
  orderValueToday: "Order value today",
  salesToday: "Sales today",
  ordersToDeliver: "Orders to deliver",
  boxesInVehicle: "Boxes in vehicle",

  // Catalogue / counter flow
  scanShopQr: "Scan shop QR",
  scanShopQrHint: "Point the camera at the QR sticker in the shop",
  scanHoldSteady: "Hold the phone steady over the sticker",
  orSearchShop: "or search shop",
  searchShopPlaceholder: "Shop name, code or phone",
  typeShopInstead: "Type shop name instead",
  loadingShops: "Loading shops…",
  noShopMatch: (search: string) => `No shop matches “${search}”.`,
  qrNotLinked: "This QR is not linked to a shop. Search the shop name instead.",
  cameraFailed: "Camera could not start. Allow camera access in phone settings, or search the shop below.",
  cameraBlackRetry: "Camera did not start. Close this and tap Scan again.",
  continueWith: (name: string) => `Continue with ${name}`,
  itemsInCart: (count: number) => `${count} ${count === 1 ? "item" : "items"} in cart`,
  continueLabel: "Continue",
  orderFor: "Order for",
  invoiceFor: "Invoice for",
  change: "Change",
  viewCart: "View cart",
  cart: "Cart",
  items: "items",
  boxes: "boxes",

  // Payment
  billLabel: (amount: string) => `Bill ${amount}`,
  cash: "Cash",
  upi: "UPI",
  cheque: "Cheque",
  card: "Card",
  otherPaymentOptions: "Other payment options",
  utrLast4: "UTR — last 4 digits",
  chequeNo: "Cheque no.",
  optional: "Optional",
  paidNow: "Paid now",
  balance: "Balance",
  extraPaid: "Extra paid",
  extraPaidNote: (amount: string) => `${amount} more than this bill — it will reduce the shop's old balance.`,
  payLater: "Pay later",
  saving: "Saving…",
  generateInvoice: "Generate invoice",

  // Day open / close (odometer)
  kmNow: "Km on the meter now",
  kmAtDayEnd: "Km on the meter at day end",
  takePhotoAndSend: "Take photo & send",
  sending: "Sending…",
  typeKmFirst: "Type the km reading first.",
  reading: "Reading",
  wrongSendAgain: "Wrong? Send again",
  helperIfAny: "Helper (if any)",
  noHelper: "No helper",
  startDayFirst: "Start your day first, then you can close it.",
  dayStartedConfirm: "Day started",
  dayStartedDetail: "Back Office will verify the photo. Start entering counters.",
  dayClosedConfirm: "Day closed",
  dayClosedDetail: "Back Office will verify the photo",
  uploadingPhoto: "Uploading photo…",

  // Stock
  stockUpdated: "Stock updated",
  boxesInVehicleNow: (boxes: number) => `${boxes} boxes in vehicle`,
  saveStock: "Save Stock",

  // Confirmations
  orderPlaced: "Order placed",
  orderSentToOffice: "Order sent to Back Office",
  invoiceGenerated: "Invoice generated",
  orderDelivered: "Order delivered",
  paymentRecorded: "Payment recorded",
  viewShareInvoice: "View / share invoice",
  received: (amount: string) => `${amount} received`,

  // Common
  loading: "Loading…",
  back: "Back",
  close: "Close",
  signIn: "Sign In",
  username: "Username",
  password: "Password",
  enterUsername: "Enter username",
  enterPassword: "Enter password",
  signingIn: "Signing in…",
  showPassword: "Show password",
  hidePassword: "Hide password",

  // New counter (marketing funnel)
  addNewCounter: "+ Add prospect",
  newCounterTitle: "New prospect",
  newCounterHint: "A shop that is not a customer yet. The office opens the real account later.",
  counterName: "Counter name",
  counterOwnerName: "Owner name",
  counterPhone: "Phone number",
  counterNotes: "Notes (optional)",
  counterNotesHint: "e.g. has a freezer, wants to start next week",
  saveCounter: "Save prospect",
  counterSaved: "Prospect saved",
  counterSavedDetail: "Sent to the office to follow up",
  enterCounterName: "Enter the counter name.",
  howInterested: "How interested are they?",
  leadHot: "Hot",
  leadHotHint: "Ready to order",
  leadWarm: "Warm",
  leadWarmHint: "Interested, needs follow-up",
  leadCold: "Cold",
  leadColdHint: "Not interested for now",
  counterPhoto: "Photo of the shop",
  takePhoto: "Take photo",
  retakePhoto: "Retake",
  photoTooLarge: "Photo is too large. Please take it again.",
  recentCounters: "Recently used",
  searchToSeeMore: "Type to search all counters",

  // Old balance at a counter
  oldBalance: "Old balance",
  collectOldPayment: "Collect old payment",
  collectOldPaymentHint: "Shop is paying earlier dues, no order today",
  amountReceived: "Amount received",
  noBalance: "Nothing pending for this counter",
  enterAmount: "Enter the amount received.",
  receiptNo: "Receipt no.",
  receiptTitle: "Payment Receipt",
  printReceipt: "Print receipt",
  sendOnWhatsApp: "Send on WhatsApp",
  dateLabel: "Date",
  collectedBy: "Received by",
  receiptThanks: "Thank you. Please keep this receipt for your records.",

  // Settings
  settingsTitle: "Settings",
  languageSection: "Language",
  languageHint: "Choose the language for the day, counter, order and billing screens.",
  languageHindi: "हिंदी",
  languageEnglish: "English",
  myAccount: "My account",
  signedInAs: "Signed in as",
  roleLabel: "Role",
  vehicleLabel: "Vehicle",
  signOut: "Sign out"
};

/**
 * Every label the app can show. Deliberately no `as const` above: the English
 * text is the shape, not the only allowed value, so Hindi can supply its own
 * wording for the same key while a missing key stays a type error.
 */
export type Labels = typeof en;

const hi: Labels = {
  // Dashboard
  hello: "नमस्ते",
  startDay: "दिन शुरू करें",
  startDayHint: "मीटर की KM डालें और मीटर का फोटो लें",
  enterCounter: "काउंटर एंटर करें",
  enterCounterHint: "जिस दुकान पर हैं उसका QR स्कैन करें या नाम खोजें",
  counterProgress: (done, withOrder) => `${done} हो गए · ${withOrder} में ऑर्डर मिला`,
  dayClosed: "दिन बंद हो गया",
  dayClosedHint: (counters, orders) => `${counters} काउंटर · ${orders} ऑर्डर · अपनी रिपोर्ट देखें`,
  dayStartedAt: (time) => `दिन शुरू हुआ ${time} बजे`,
  closedByMistake: "गलती से बंद हो गया?",
  reopenDay: "दिन फिर खोलें",
  reopening: "खोल रहे हैं…",

  // Dashboard actions and counters
  deliverOrders: "ऑर्डर डिलीवर करें",
  loadStock: "स्टॉक लोड करें",
  closeDay: "दिन बंद करें",
  myDailyReport: "मेरी रोज़ की रिपोर्ट",
  countersVisited: "काउंटर गए",
  ordersTaken: "ऑर्डर लिए",
  invoicesMade: "बिल बने",
  noOrder: "ऑर्डर नहीं",
  orderValueToday: "आज का ऑर्डर अमाउंट",
  salesToday: "आज की सेल",
  ordersToDeliver: "डिलीवर करने बाकी",
  boxesInVehicle: "गाड़ी में बॉक्स",

  // Catalogue / counter flow
  scanShopQr: "दुकान का QR स्कैन करें",
  scanShopQrHint: "कैमरा दुकान के QR स्टिकर पर रखें",
  scanHoldSteady: "फोन को स्टिकर पर स्थिर रखें",
  orSearchShop: "या दुकान खोजें",
  searchShopPlaceholder: "दुकान का नाम, कोड या फोन",
  typeShopInstead: "नाम से खोजें",
  loadingShops: "दुकानें लोड हो रही हैं…",
  noShopMatch: (search) => `“${search}” से कोई दुकान नहीं मिली`,
  qrNotLinked: "यह QR किसी दुकान से जुड़ा नहीं है। नाम से खोजें।",
  cameraFailed: "कैमरा शुरू नहीं हुआ। फोन की सेटिंग में कैमरा allow करें, या नीचे नाम से खोजें।",
  cameraBlackRetry: "कैमरा शुरू नहीं हुआ। बंद करके फिर स्कैन करें।",
  continueWith: (name) => `${name} के साथ आगे बढ़ें`,
  itemsInCart: (count) => `कार्ट में ${count} आइटम`,
  continueLabel: "आगे बढ़ें",
  orderFor: "ऑर्डर किसके लिए",
  invoiceFor: "बिल किसके लिए",
  change: "बदलें",
  viewCart: "कार्ट देखें",
  cart: "कार्ट",
  items: "आइटम",
  boxes: "बॉक्स",

  // Payment
  billLabel: (amount) => `बिल ${amount}`,
  cash: "कैश",
  upi: "UPI",
  cheque: "चेक",
  card: "कार्ड",
  otherPaymentOptions: "पेमेंट के दूसरे तरीके",
  utrLast4: "UTR के आख़िरी 4 अंक",
  chequeNo: "चेक नंबर",
  optional: "ज़रूरी नहीं",
  paidNow: "अभी मिला",
  balance: "बाकी",
  extraPaid: "ज़्यादा मिला",
  extraPaidNote: (amount) => `${amount} इस बिल से ज़्यादा — यह दुकान के पुराने बाकी में घटेगा`,
  payLater: "बाद में लेंगे",
  saving: "सेव हो रहा है…",
  generateInvoice: "बिल बनाएँ",

  // Day open / close (odometer)
  kmNow: "अभी मीटर की KM",
  kmAtDayEnd: "दिन ख़त्म पर मीटर की KM",
  takePhotoAndSend: "फोटो लेकर भेजें",
  sending: "भेज रहे हैं…",
  typeKmFirst: "पहले KM लिखें",
  reading: "रीडिंग",
  wrongSendAgain: "ग़लत है? फिर भेजें",
  helperIfAny: "हेल्पर (अगर कोई हो)",
  noHelper: "कोई हेल्पर नहीं",
  startDayFirst: "पहले दिन शुरू करें, फिर बंद कर पाएँगे",
  dayStartedConfirm: "दिन शुरू हो गया",
  dayStartedDetail: "बैक ऑफिस फोटो चेक करेगा। काउंटर एंटर करना शुरू करें।",
  dayClosedConfirm: "दिन बंद हो गया",
  dayClosedDetail: "बैक ऑफिस फोटो चेक करेगा",
  uploadingPhoto: "फोटो अपलोड हो रही है…",

  // Stock
  stockUpdated: "स्टॉक अपडेट हो गया",
  boxesInVehicleNow: (boxes) => `गाड़ी में ${boxes} बॉक्स`,
  saveStock: "स्टॉक सेव करें",

  // Confirmations
  orderPlaced: "ऑर्डर लग गया",
  orderSentToOffice: "ऑर्डर बैक ऑफिस को भेज दिया",
  invoiceGenerated: "बिल बन गया",
  orderDelivered: "ऑर्डर डिलीवर हो गया",
  paymentRecorded: "पेमेंट दर्ज हो गया",
  viewShareInvoice: "बिल देखें / भेजें",
  received: (amount) => `${amount} मिला`,

  // Common
  loading: "लोड हो रहा है…",
  back: "वापस",
  close: "बंद करें",
  signIn: "साइन इन करें",
  username: "यूज़रनेम",
  password: "पासवर्ड",
  enterUsername: "यूज़रनेम डालें",
  enterPassword: "पासवर्ड डालें",
  signingIn: "साइन इन हो रहा है…",
  showPassword: "पासवर्ड दिखाएँ",
  hidePassword: "पासवर्ड छिपाएँ",

  // New counter (marketing funnel)
  addNewCounter: "+ प्रॉस्पेक्ट जोड़ें",
  newCounterTitle: "नया प्रॉस्पेक्ट",
  newCounterHint: "जो दुकान अभी कस्टमर नहीं है। असली अकाउंट ऑफिस बाद में खोलेगा।",
  counterName: "काउंटर का नाम",
  counterOwnerName: "मालिक का नाम",
  counterPhone: "फोन नंबर",
  counterNotes: "नोट (ज़रूरी नहीं)",
  counterNotesHint: "जैसे फ्रीज़र है, अगले हफ़्ते शुरू करना चाहते हैं",
  saveCounter: "प्रॉस्पेक्ट सेव करें",
  counterSaved: "प्रॉस्पेक्ट सेव हो गया",
  counterSavedDetail: "ऑफिस को फॉलो-अप के लिए भेज दिया",
  enterCounterName: "काउंटर का नाम लिखें।",
  howInterested: "कितनी दिलचस्पी है?",
  leadHot: "हॉट",
  leadHotHint: "अभी ऑर्डर देने को तैयार",
  leadWarm: "वॉर्म",
  leadWarmHint: "दिलचस्पी है, फिर मिलना है",
  leadCold: "कोल्ड",
  leadColdHint: "अभी दिलचस्पी नहीं",
  counterPhoto: "दुकान का फोटो",
  takePhoto: "फोटो लें",
  retakePhoto: "दोबारा लें",
  photoTooLarge: "फोटो बहुत बड़ी है। दोबारा लें।",
  recentCounters: "हाल में इस्तेमाल किए",
  searchToSeeMore: "सभी काउंटर खोजने के लिए टाइप करें",

  // Old balance at a counter
  oldBalance: "पुराना बाकी",
  collectOldPayment: "पुराना पेमेंट लें",
  collectOldPaymentHint: "दुकान पुराना बाकी दे रही है, आज ऑर्डर नहीं",
  amountReceived: "मिली रकम",
  noBalance: "इस काउंटर का कुछ बाकी नहीं है",
  enterAmount: "मिली रकम लिखें।",
  receiptNo: "रसीद नंबर",
  receiptTitle: "पेमेंट रसीद",
  printReceipt: "रसीद प्रिंट करें",
  sendOnWhatsApp: "व्हाट्सऐप पर भेजें",
  dateLabel: "तारीख़",
  collectedBy: "लिया",
  receiptThanks: "धन्यवाद। यह रसीद अपने पास रखें।",

  // Settings
  settingsTitle: "सेटिंग",
  languageSection: "भाषा",
  languageHint: "दिन, काउंटर, ऑर्डर और बिलिंग स्क्रीन की भाषा चुनें।",
  languageHindi: "हिंदी",
  languageEnglish: "English",
  myAccount: "मेरा अकाउंट",
  signedInAs: "साइन इन हैं",
  roleLabel: "काम",
  vehicleLabel: "गाड़ी",
  signOut: "साइन आउट करें"
};

export type Language = "hi" | "en";

export const labelsFor = (language: Language): Labels => (language === "en" ? en : hi);

export const languageStorageKey = "chills.language";
