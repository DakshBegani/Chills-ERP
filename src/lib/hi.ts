/**
 * Labels for the screens field staff use all day (dashboard, counter round,
 * catalogue, payment, day open/close, stock, daily report).
 *
 * Written the way the team actually speaks: Devanagari script, but the trade
 * words stay the English ones they already know, transliterated — ऑर्डर, not
 * आदेश; स्टॉक, not भंडार; बिल, not बीजक. Abbreviations and codes keep Latin
 * letters (QR, UPI, UTR, KM, PDF, ₹), because that is how they appear on
 * stickers, phones and printouts.
 *
 * Office and admin screens (settings, analytics, price lists, access) stay in
 * English — they are used by the owner and back office, not on the road.
 */
export const hi = {
  // Dashboard
  hello: "नमस्ते",
  startDay: "दिन शुरू करें",
  startDayHint: "मीटर की KM डालें और मीटर का फोटो लें",
  enterCounter: "काउंटर एंटर करें",
  enterCounterHint: "जिस दुकान पर हैं उसका QR स्कैन करें या नाम खोजें",
  counterProgress: (done: number, withOrder: number) => `${done} हो गए · ${withOrder} में ऑर्डर मिला`,
  dayClosed: "दिन बंद हो गया",
  dayClosedHint: (counters: number, orders: number) => `${counters} काउंटर · ${orders} ऑर्डर · अपनी रिपोर्ट देखें`,
  dayStartedAt: (time: string) => `दिन शुरू हुआ ${time} बजे`,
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
  noShopMatch: (search: string) => `“${search}” से कोई दुकान नहीं मिली`,
  qrNotLinked: "यह QR किसी दुकान से जुड़ा नहीं है। नाम से खोजें।",
  cameraFailed: "कैमरा शुरू नहीं हुआ। फोन की सेटिंग में कैमरा allow करें, या नीचे नाम से खोजें।",
  cameraBlackRetry: "कैमरा शुरू नहीं हुआ। बंद करके फिर स्कैन करें।",
  continueWith: (name: string) => `${name} के साथ आगे बढ़ें`,
  itemsInCart: (count: number) => `कार्ट में ${count} आइटम`,
  continueLabel: "आगे बढ़ें",
  orderFor: "ऑर्डर किसके लिए",
  invoiceFor: "बिल किसके लिए",
  change: "बदलें",
  viewCart: "कार्ट देखें",
  cart: "कार्ट",
  items: "आइटम",
  boxes: "बॉक्स",

  // Payment
  billLabel: (amount: string) => `बिल ${amount}`,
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
  extraPaidNote: (amount: string) => `${amount} इस बिल से ज़्यादा — यह दुकान के पुराने बाकी में घटेगा`,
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
  boxesInVehicleNow: (boxes: number) => `गाड़ी में ${boxes} बॉक्स`,
  saveStock: "स्टॉक सेव करें",

  // Confirmations
  orderPlaced: "ऑर्डर लग गया",
  orderSentToOffice: "ऑर्डर बैक ऑफिस को भेज दिया",
  invoiceGenerated: "बिल बन गया",
  orderDelivered: "ऑर्डर डिलीवर हो गया",
  paymentRecorded: "पेमेंट दर्ज हो गया",
  viewShareInvoice: "बिल देखें / भेजें",
  received: (amount: string) => `${amount} मिला`,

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
  hidePassword: "पासवर्ड छिपाएँ"
} as const;
