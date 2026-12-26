/**
 * Words of the public store page (/store, /store/fr, /store/en). Everything here describes what the
 * app really does today; prices are the platform's defaults (the page updates them from
 * platform/config when the platform owner changes them).
 */
import type { SiteLang } from "@/lib/site";

export type Feature = {
  id: string;
  title: string;
  text: string;
  points: string[];
  /** screenshots in public/media (phone 600×1311, desktop 1600×1000) */
  phone?: string;
  desk?: string;
  alt: string;
};

export type SiteCopy = {
  meta: { title: string; description: string; keywords: string[] };
  nav: { features: string; video: string; pricing: string; download: string; faq: string; open: string; menu: string };
  hero: { title: string; sub: string; cta: string; cta2: string; note: string; facts: string[] };
  ticket: { head: string; rows: [string, string][]; foot: string };
  video: { title: string; sub: string; items: { id: string; title: string; text: string }[] };
  features: { title: string; sub: string; items: Feature[] };
  more: { title: string; items: { src: string; text: string }[] };
  segments: { title: string; sub: string; items: { emoji: string; name: string; text: string }[] };
  steps: { title: string; items: { title: string; text: string }[] };
  pricing: {
    title: string; sub: string; firstLabel: string; thenLabel: string; perMonth: string;
    includesTitle: string; includes: string[]; howTitle: string; how: string[]; usd: string; cta: string;
  };
  download: {
    title: string; sub: string;
    android: string; androidNote: string; windows: string; windowsNote: string; portable: string; web: string; webNote: string; tip: string;
  };
  faq: { title: string; items: { q: string; a: string }[] };
  final: { title: string; sub: string; cta: string };
  footer: { made: string; rights: string; product: string; pay: string };
};

const ar: SiteCopy = {
  meta: {
    title: "طاهيرو تاجر | برنامج كاشير وتسيير المحل: البيع، الكريدي، المخزون",
    description:
      "برنامج المحل على الهاتف والحاسوب، بالإنترنت وبدونه: البيع بالقطعة والوزن والمبلغ، الكريدي وديون الموردين، المخزون، الفواتير، العمال وعدة محلات. الشهر الأول بـ {first}، ثم {monthly} شهريًا.",
    keywords: [
      "برنامج كاشير", "برنامج محل", "برنامج تسيير المحل", "نظام نقاط البيع", "برنامج الكريدي", "ديون الزبائن",
      "برنامج المخزون", "برنامج فواتير", "برنامج الحانوت", "برنامج مواد البناء", "برنامج بيع التمور", "برنامج كاشير المغرب",
      "طاهيرو تاجر", "Tahiro POS",
    ],
  },
  nav: { features: "المزايا", video: "الفيديو", pricing: "الثمن", download: "التحميل", faq: "الأسئلة", open: "افتح النظام", menu: "القائمة" },
  hero: {
    title: "برنامج المحل الذي يعرف كيف تبيع",
    sub:
      "تبيع التمر بالكرتونة أو بالكيلو أو «بعشرة دراهم»، تسجّل الكريدي على زبائنك، وتعرف رأس مالك وربحك كل يوم. على الهاتف والحاسوب معًا، ويستمر في العمل إذا انقطع الإنترنت.",
    cta: "أنشئ حسابك وشاهد النظام",
    cta2: "شاهد الفيديو",
    note: "المعاينة مجانية. الشهر الأول {first}، ثم {monthly} شهريًا، بلا التزام.",
    facts: ["يعمل بدون إنترنت", "الهاتف والحاسوب والموقع على البيانات نفسها", "الكريدي وديون الموردين بلا دفتر"],
  },
  ticket: {
    head: "تذكرة الاشتراك",
    rows: [
      ["الشهر الأول", "{first}"],
      ["بعده، كل شهر", "{monthly}"],
      ["المنتجات والفواتير", "بلا حد"],
      ["الأجهزة", "كلها"],
      ["الإنترنت", "ليس شرطًا"],
    ],
    foot: "تدفع شهرًا بشهر عبر PayPal أو بطاقتك البنكية",
  },
  video: {
    title: "شاهد النظام وهو يعمل",
    sub: "مقاطع قصيرة مسجّلة من النظام نفسه على هاتف، بالبيانات التجريبية للمحل.",
    items: [
      { id: "sale", title: "بيع بالكاش في ثوانٍ", text: "تختار السلعة، تكتب ما أعطاك الزبون، فيظهر الباقي وتُطبع الفاتورة." },
      { id: "dates", title: "التمر: كرتونة أو كيلو أو مبلغ", text: "كرتونة بـ 145، كيلو بـ 45، أو «عطيني بعشرة دراهم»: النظام يحسب الوزن وحده." },
      { id: "coupon", title: "خصم الزيارة القادمة", text: "الفاتورة تحمل قسيمة بباركود. في المرة القادمة تمسحها، فيُخصم المبلغ مرة واحدة." },
      { id: "debts", title: "الكريدي بلا دفتر", text: "كشف حساب كل زبون في لحظة، ودفعة جزئية تنقص الدين فورًا." },
    ],
  },
  features: {
    title: "كل ما يحتاجه محلك، بالتفصيل",
    sub: "هذه شاشات النظام الحقيقية. كل ما تراه هنا يعمل اليوم.",
    items: [
      {
        id: "pos", title: "شاشة بيع سريعة", desk: "desk-pos", phone: "phone-cart",
        alt: "شاشة البيع في طاهيرو تاجر: المنتجات والفاتورة ومجموعها",
        text: "صُنعت للكاشير الذي لا وقت له: كل شيء بضغطة واحدة أو بلوحة المفاتيح.",
        points: [
          "عدة فواتير مفتوحة في الوقت نفسه لعدة زبائن",
          "قارئ الباركود (USB أو بلوتوث) أو كاميرا الهاتف",
          "اكتب المبلغ بلوحة مفاتيح الحاسوب أو بأزرار الشاشة، ويظهر الباقي فورًا",
          "كاش، بطاقة، كريدي، أو دفع مختلط في الفاتورة نفسها",
          "اختصارات: F2 فاتورة جديدة، F9 دفع كاش، F8 بيع بالدين",
          "طباعة الفاتورة على 58 أو 80 ملم، أو إرسالها على واتساب",
        ],
      },
      {
        id: "units", title: "بالقطعة والوزن والمبلغ", phone: "phone-chooser",
        alt: "اختيار طريقة بيع التمر: بالكرتونة أو بالكيلو أو بسعر يدوي",
        text: "كل منتج يُباع كما يُباع في محلك، ويُحسب بدقة إلى السنتيم.",
        points: [
          "التمر: الكرتونة (5 كيلو) بـ 145، الكيلو بـ 45، أو المبلغ الذي يطلبه الزبون",
          "الإسمنت بالكيس أو بالكيلو، والقماش بالمتر، والعطر بالمليلتر",
          "كل الوحدات: قطعة، كيلو، غرام، لتر، متر، صندوق، كيس، دزينة وغيرها",
          "ثمن الجملة وهامش الربح يُقترحان وحدهما",
        ],
      },
      {
        id: "credit", title: "الكريدي وديون الموردين", desk: "desk-ledger", phone: "phone-ledger",
        alt: "دفتر الديون: رصيد كل زبون وسقفه وأعمار الديون",
        text: "انتهى زمن الدفتر الذي يضيع أو يُمسح. كل درهم على زبائنك، وكل درهم عليك، أمامك.",
        points: [
          "رصيد كل زبون، وسقف الدين، وتنبيه حين يتجاوزه",
          "كشف حساب مفصل لكل زبون ومورد، يُطبع أو يُرسل",
          "دفعة جزئية أو كاملة؛ وإذا دفع الزبون أكثر من فاتورته نقص دينه القديم",
          "أعمار الديون: حتى 30 يومًا، من 31 إلى 60، وأكثر من 60",
          "ما عليك لكل مورد، وما دفعته، وما بقي",
        ],
      },
      {
        id: "purchases", title: "المشتريات وقراءة فاتورة المورد بالتصوير", phone: "phone-purchases",
        alt: "سجل المشتريات وفواتير الموردين",
        text: "صوّر فاتورة المورد، فيقترح النظام أسطرها لتراجعها وتحفظها.",
        points: [
          "قراءة الأسطر والكميات والأثمان من صورة الفاتورة",
          "المخزون وثمن الشراء يتحدثان وحدهما",
          "الدفع للمورد كاش أو بالبنك أو بالدين",
          "رقم فاتورة المورد وتاريخها محفوظان مع كل شراء",
        ],
      },
      {
        id: "stock", title: "المخزون والباركود", phone: "phone-inventory",
        alt: "شاشة المخزون: قيمة السلع والتنبيهات والباركود",
        text: "تعرف ما عندك، وما قارب النفاد، وما قارب انتهاء صلاحيته.",
        points: [
          "تنبيه بالسلع التي نزلت تحت الحد الأدنى",
          "طباعة ملصقات الباركود لمنتجاتك",
          "تاريخ الصلاحية، والأرقام التسلسلية للهواتف والأجهزة",
          "قيمة المخزون بثمن الشراء وبثمن البيع",
          "استيراد المنتجات وتصديرها بملف CSV (Excel)",
        ],
      },
      {
        id: "team", title: "العمال والمحلات", phone: "phone-staff",
        alt: "حسابات العمال ورمز المحل لدخولهم",
        text: "كل عامل بحسابه وصلاحياته، وكل محل بمخزونه، تحت عينك.",
        points: [
          "حساب لكل عامل: اسم مستخدم وكلمة سر ورمز محلك",
          "صلاحيات لكل عامل: البيع، الدين، الشراء، المصاريف، الإرجاع، الحذف",
          "العامل لا يرى إلا فواتيره، ولا يرى أرباحك",
          "عدة محلات في حساب واحد، بمخزون مستقل أو كتالوج مشترك",
          "أداء كل عامل: مبيعاته، فواتيره، عمولته",
        ],
      },
      {
        id: "invoice", title: "فاتورة باسم محلك، وخصم يعيد الزبون", phone: "phone-coupon",
        alt: "فاتورة بيع تحمل قسيمة خصم للزيارة القادمة مع باركود",
        text: "اكتب عنوان الفاتورة وعروضك ورسالة الشكر، واجعل كل فاتورة سببًا لعودة زبونك.",
        points: [
          "عنوان الفاتورة، عنوان المحل، العروض، ورسالة الشكر",
          "خصم للزيارة القادمة بشرط الاحتفاظ بالفاتورة، بعدة مستويات حسب المبلغ",
          "القسيمة تُستعمل مرة واحدة، ولها تاريخ صلاحية",
          "تُمسح بالباركود أو يُكتب رمزها، ويطبّقها أي عامل",
        ],
      },
      {
        id: "reports", title: "التقارير والأرباح", desk: "desk-reports", phone: "phone-reports",
        alt: "ملخص المبيعات والمشتريات لليوم والأسبوع والشهر",
        text: "أرقام واضحة كل مساء: ماذا بعت، وماذا اشتريت، وكم ربحت.",
        points: [
          "مبيعات ومشتريات اليوم والأسبوع والشهر، كاش وبطاقة ودين",
          "الربح الإجمالي، والسيولة، ورأس المال",
          "تقرير نهاية اليوم (Z) وإغلاق الصندوق",
          "سجل المراقبة: من فعل ماذا، ومتى، ومن أي جهاز",
        ],
      },
    ],
  },
  more: {
    title: "شاشات أخرى من النظام",
    items: [
      { src: "phone-pos", text: "شاشة البيع: البحث، الأصناف، وهامش الربح بضغطة" },
      { src: "phone-receipt", text: "الفاتورة بعد البيع، جاهزة للطباعة أو المشاركة" },
      { src: "phone-recall", text: "الاستدعاء بالرمز: منتج أو زبون أو مورد برقم قصير" },
      { src: "phone-shops", text: "المحلات: كل محل بمبيعاته ومخزونه ومتجره العام" },
      { src: "phone-invoice", text: "إعدادات الفاتورة مع معاينة تتغير وأنت تكتب" },
    ],
  },
  segments: {
    title: "لكل نوع من المحلات",
    sub: "وحدات القياس والأسعار وطرق البيع تتكيف مع ما تبيعه.",
    items: [
      { emoji: "🧱", name: "مواد البناء", text: "الإسمنت بالكيس أو بالكيلو، الحديد بالقصبة، والكريدي للمقاولين." },
      { emoji: "🛒", name: "البقالة والحانوت", text: "بيع سريع بالباركود، وكريدي الجيران، والتنبيه بالنفاد." },
      { emoji: "🌴", name: "التمور والفواكه الجافة", text: "بالكرتونة أو بالكيلو أو بالمبلغ الذي يطلبه الزبون." },
      { emoji: "🌸", name: "العطور والعطارة", text: "بالمليلتر والغرام والقنينة، وهامش ربح لكل منتج." },
      { emoji: "👕", name: "الملابس والأقمشة", text: "المقاسات والألوان، والقماش بالمتر." },
      { emoji: "📱", name: "الهواتف والإكسسوارات", text: "الرقم التسلسلي لكل هاتف، والضمان في الفاتورة." },
      { emoji: "📚", name: "المكتبات", text: "آلاف المنتجات بالباركود، والبيع بالجملة للمدارس." },
      { emoji: "🥖", name: "المخبزات والمقاهي", text: "بيع سريع على عدة فواتير مفتوحة في الوقت نفسه." },
    ],
  },
  steps: {
    title: "ابدأ في ثلاث خطوات",
    items: [
      { title: "حمّل التطبيق أو افتح الموقع", text: "تطبيق أندرويد، برنامج ويندوز، أو أي متصفح على الحاسوب والآيفون." },
      { title: "أنشئ حساب صاحب المحل", text: "ببريدك الإلكتروني، ثم أكّده. تجوّل في كل الشاشات بالبيانات التجريبية كما تشاء." },
      { title: "فعّل الشهر الأول بـ {first}", text: "عبر PayPal أو بطاقتك البنكية، ثم ابدأ بمحلك الحقيقي على كل أجهزتك." },
    ],
  },
  pricing: {
    title: "ثمن واضح، بلا مفاجآت",
    sub: "كل المزايا في اشتراك واحد. لا ثمن لكل جهاز، ولا لكل عامل، ولا لكل فاتورة.",
    firstLabel: "الشهر الأول",
    thenLabel: "ثم كل شهر",
    perMonth: "شهريًا",
    includesTitle: "يشمل",
    includes: [
      "كل المزايا، بلا حد في المنتجات والفواتير والزبائن",
      "كل أجهزتك: الهاتف، التابلت، الحاسوب، الموقع",
      "حسابات العمال، وعدة محلات",
      "كل تحسين جديد يصلك وحده",
    ],
    howTitle: "كيف يعمل الاشتراك",
    how: [
      "تدفع شهرًا بشهر، ولا تجديد تلقائي من بطاقتك",
      "يذكّرك النظام قبل نهاية الشهر بخمسة أيام",
      "الشهر الذي تدفعه مبكرًا يبدأ بعد آخر يوم من شهرك الحالي",
      "إذا انتهى الشهر دون دفع يتوقف النظام، وتبقى بياناتك محفوظة وتعود كاملة فور الدفع",
    ],
    usd: "يُخصم المبلغ بالدولار، نحو {firstUsd} للشهر الأول و{monthlyUsd} للشهر، لأن PayPal لا يقبل الدرهم؛ ويحوّله بنكك تلقائيًا.",
    cta: "ابدأ الآن",
  },
  download: {
    title: "حمّل النظام",
    sub: "التطبيق نفسه على كل جهاز، وبياناتك تتبعك من جهاز إلى آخر.",
    android: "تطبيق أندرويد",
    androidNote: "ملف APK للهاتف والتابلت",
    windows: "برنامج ويندوز",
    windowsNote: "مثبّت لويندوز 10 و11",
    portable: "نسخة محمولة بلا تثبيت",
    web: "افتح في المتصفح",
    webNote: "الآيفون، الماك، وأي حاسوب",
    tip: "أول مرة على أندرويد: اسمح بتثبيت التطبيقات من هذا المصدر حين يطلب الهاتف ذلك.",
  },
  faq: {
    title: "أسئلة يطرحها أصحاب المحلات",
    items: [
      { q: "هل يعمل بدون إنترنت؟", a: "نعم. تبيع وتسجّل الكريدي والمشتريات بدون إنترنت، ويحفظ الجهاز كل شيء ثم يرسله وحده حين يعود الاتصال. أول دخول على جهاز جديد فقط يحتاج إلى الإنترنت." },
      { q: "هل أستطيع تجربته قبل أن أدفع؟", a: "نعم. حمّل التطبيق وأنشئ حسابك، وتجوّل في كل الشاشات ببيانات محل تجريبي. لا تُحفظ أي عملية حتى تفعّل اشتراكك." },
      { q: "كم الثمن؟", a: "{first} للشهر الأول، ثم {monthly} شهريًا. لا ثمن إضافي للأجهزة أو العمال أو المحلات." },
      { q: "كيف أدفع؟", a: "من صفحة الاشتراك، عبر PayPal برصيدك أو ببطاقتك البنكية. يُخصم ما يعادل المبلغ بالدولار، ويُفعَّل الاشتراك على كل أجهزتك خلال لحظات." },
      { q: "ماذا يحدث إذا لم أدفع الشهر الموالي؟", a: "يذكّرك النظام قبل نهاية الشهر بخمسة أيام. إذا انتهى الشهر دون دفع، يتوقف النظام على كل الأجهزة، بالإنترنت وبدونه. لا يُحذف شيء: منتجاتك وفواتيرك وديونك تعود كاملة فور الدفع." },
      { q: "هل يتجدد الاشتراك تلقائيًا من بطاقتي؟", a: "لا. تدفع كل شهر بنفسك حين تريد، ولا يُخصم شيء دون أن تضغط «ادفع»." },
      { q: "من يرى بياناتي؟", a: "أنت، وعمالك حسب الصلاحيات التي تعطيهم فقط. بيانات كل محل في حساب خاص به على خوادم Google (Firebase) في أوروبا، وتمنع قواعد الحماية أي حساب آخر من قراءتها." },
      { q: "على كم جهاز أستطيع استعماله؟", a: "على كل أجهزتك: هواتف، تابلت، حواسيب، والموقع. كلها على البيانات نفسها في اللحظة نفسها." },
      { q: "هل يعمل مع قارئ الباركود والطابعة؟", a: "نعم: قارئ الباركود USB أو بلوتوث، وكاميرا الهاتف، وطابعات الفواتير 58 و80 ملم." },
      { q: "هل أستطيع إضافة عمال؟", a: "نعم، بلا حد. لكل عامل اسم مستخدم وكلمة سر وصلاحياته، ويرى فواتيره فقط." },
      { q: "هل يناسب محل مواد البناء أو بيع التمور؟", a: "نعم. البيع بالكيس أو بالكيلو أو بالكرتونة أو بالمبلغ، والكريدي للزبائن والمقاولين، وكشوف الحساب." },
      { q: "هل يعمل على الآيفون؟", a: "نعم، من المتصفح، ويمكنك إضافته إلى الشاشة الرئيسية ليعمل كتطبيق." },
      { q: "عندي منتجاتي في ملف Excel، هل أنقلها؟", a: "نعم، تستورد المنتجات من ملف CSV (يحفظه Excel)، وتصدّرها متى شئت." },
      { q: "بأي لغة يعمل؟", a: "العربية والفرنسية والإنجليزية والإسبانية والبرتغالية والتركية، بالدرهم أو بعملة أخرى." },
    ],
  },
  final: {
    title: "جرّبه اليوم في محلك",
    sub: "أنشئ حسابك في دقيقة، وتجوّل في النظام كله، ثم فعّل الشهر الأول بـ {first}.",
    cta: "أنشئ حسابك الآن",
  },
  footer: {
    made: "صُنع في تطوان، المغرب",
    rights: "كل الحقوق محفوظة",
    product: "طاهيرو تاجر",
    pay: "صفحة الاشتراك",
  },
};

const fr: SiteCopy = {
  meta: {
    title: "Tahiro POS | Logiciel de caisse et de gestion de magasin au Maroc",
    description:
      "Le logiciel du magasin sur téléphone et ordinateur, en ligne et hors ligne : vente à la pièce, au poids ou au montant, crédit clients et dettes fournisseurs, stock, factures, employés et plusieurs magasins. Premier mois à {first}, puis {monthly} par mois.",
    keywords: [
      "logiciel de caisse Maroc", "logiciel gestion de stock Maroc", "logiciel caisse magasin", "point de vente", "gestion crédit clients",
      "logiciel facturation Maroc", "logiciel quincaillerie", "logiciel épicerie", "caisse enregistreuse Android", "Tahiro POS",
    ],
  },
  nav: { features: "Fonctions", video: "Vidéo", pricing: "Prix", download: "Télécharger", faq: "Questions", open: "Ouvrir", menu: "Menu" },
  hero: {
    title: "Le logiciel de caisse qui vend comme vous",
    sub:
      "Vendez les dattes au carton, au kilo ou « pour 10 dirhams », notez le crédit de vos clients et connaissez votre capital et votre bénéfice chaque jour. Sur le téléphone et l'ordinateur à la fois, et il continue de fonctionner sans internet.",
    cta: "Créez votre compte et découvrez",
    cta2: "Voir la vidéo",
    note: "L'aperçu est gratuit. Premier mois {first}, puis {monthly} par mois, sans engagement.",
    facts: ["Fonctionne hors ligne", "Téléphone, ordinateur et site sur les mêmes données", "Crédit clients et dettes fournisseurs sans cahier"],
  },
  ticket: {
    head: "Ticket d'abonnement",
    rows: [
      ["Premier mois", "{first}"],
      ["Puis chaque mois", "{monthly}"],
      ["Produits et factures", "illimités"],
      ["Appareils", "tous"],
      ["Internet", "pas obligatoire"],
    ],
    foot: "Payez mois par mois par PayPal ou carte bancaire",
  },
  video: {
    title: "Le système en action",
    sub: "De courtes vidéos enregistrées sur un téléphone, avec le magasin de démonstration.",
    items: [
      { id: "sale", title: "Une vente en espèces en quelques secondes", text: "Choisissez l'article, tapez ce que le client donne : la monnaie s'affiche et la facture s'imprime." },
      { id: "dates", title: "Les dattes : carton, kilo ou montant", text: "Carton à 145, kilo à 45, ou « pour 10 dirhams » : le poids est calculé tout seul." },
      { id: "coupon", title: "Remise à la prochaine visite", text: "La facture porte un bon avec code-barres. La fois suivante on le scanne : la remise s'applique une seule fois." },
      { id: "debts", title: "Le crédit sans cahier", text: "Le relevé de chaque client en un instant, et un acompte qui réduit la dette aussitôt." },
    ],
  },
  features: {
    title: "Tout ce dont votre magasin a besoin",
    sub: "Ce sont les vrais écrans du système. Tout ce que vous voyez fonctionne aujourd'hui.",
    items: [
      {
        id: "pos", title: "Une caisse rapide", desk: "desk-pos", phone: "phone-cart",
        alt: "Écran de vente de Tahiro POS : produits, facture et total",
        text: "Pensée pour le caissier pressé : tout se fait d'un geste ou au clavier.",
        points: [
          "Plusieurs factures ouvertes à la fois pour plusieurs clients",
          "Lecteur de codes-barres (USB ou Bluetooth) ou caméra du téléphone",
          "Le montant se tape au clavier de l'ordinateur ou à l'écran, la monnaie s'affiche aussitôt",
          "Espèces, carte, crédit ou paiement mixte sur la même facture",
          "Raccourcis : F2 nouvelle facture, F9 espèces, F8 vente à crédit",
          "Facture imprimée en 58 ou 80 mm, ou envoyée sur WhatsApp",
        ],
      },
      {
        id: "units", title: "À la pièce, au poids ou au montant", phone: "phone-chooser",
        alt: "Choix de la vente des dattes : au carton, au kilo ou au montant",
        text: "Chaque produit se vend comme dans votre magasin, au centime près.",
        points: [
          "Les dattes : le carton (5 kg) à 145, le kilo à 45, ou le montant demandé par le client",
          "Le ciment au sac ou au kilo, le tissu au mètre, le parfum au millilitre",
          "Toutes les unités : pièce, kilo, gramme, litre, mètre, carton, sac, douzaine…",
          "Prix de gros et marge proposés automatiquement",
        ],
      },
      {
        id: "credit", title: "Crédit clients et dettes fournisseurs", desk: "desk-ledger", phone: "phone-ledger",
        alt: "Carnet de crédit : solde de chaque client, plafond et ancienneté",
        text: "Fini le cahier qui se perd. Chaque dirham que l'on vous doit, et chaque dirham que vous devez, sous vos yeux.",
        points: [
          "Le solde de chaque client, son plafond et une alerte en cas de dépassement",
          "Relevé détaillé de chaque client et fournisseur, imprimé ou envoyé",
          "Acompte ou paiement complet ; ce que le client paie en plus réduit son ancienne dette",
          "Ancienneté des dettes : jusqu'à 30 jours, 31 à 60, plus de 60",
          "Ce que vous devez à chaque fournisseur, payé et reste à payer",
        ],
      },
      {
        id: "purchases", title: "Achats et lecture des factures fournisseurs par photo", phone: "phone-purchases",
        alt: "Historique des achats et factures fournisseurs",
        text: "Photographiez la facture du fournisseur : le système propose ses lignes, vous vérifiez et enregistrez.",
        points: [
          "Lignes, quantités et prix lus depuis la photo",
          "Stock et prix d'achat mis à jour automatiquement",
          "Paiement du fournisseur en espèces, par banque ou à crédit",
          "Numéro et date de la facture fournisseur gardés avec chaque achat",
        ],
      },
      {
        id: "stock", title: "Stock et codes-barres", phone: "phone-inventory",
        alt: "Écran du stock : valeur, alertes et codes-barres",
        text: "Vous savez ce que vous avez, ce qui manque bientôt et ce qui va expirer.",
        points: [
          "Alerte pour les articles sous le seuil minimum",
          "Impression des étiquettes code-barres",
          "Dates de péremption et numéros de série des téléphones",
          "Valeur du stock au prix d'achat et au prix de vente",
          "Import et export des produits en CSV (Excel)",
        ],
      },
      {
        id: "team", title: "Employés et magasins", phone: "phone-staff",
        alt: "Comptes des employés et code du magasin pour leur connexion",
        text: "Chaque employé avec son compte et ses droits, chaque magasin avec son stock.",
        points: [
          "Un compte par employé : nom d'utilisateur, mot de passe et code de votre magasin",
          "Des droits par employé : vente, crédit, achat, dépenses, retours, suppression",
          "L'employé ne voit que ses factures, jamais votre bénéfice",
          "Plusieurs magasins dans un compte, stock séparé ou catalogue partagé",
          "Performance de chaque employé : ventes, factures, commission",
        ],
      },
      {
        id: "invoice", title: "Une facture à votre nom, et une remise qui fait revenir", phone: "phone-coupon",
        alt: "Facture avec un bon de remise pour la prochaine visite",
        text: "Titre, offres et message de remerciement : chaque facture devient une raison de revenir.",
        points: [
          "Titre de la facture, adresse, offres et message de remerciement",
          "Remise à la prochaine visite si le client garde la facture, à plusieurs paliers",
          "Le bon sert une seule fois et a une date de validité",
          "Il se scanne ou se tape, et n'importe quel employé l'applique",
        ],
      },
      {
        id: "reports", title: "Rapports et bénéfices", desk: "desk-reports", phone: "phone-reports",
        alt: "Résumé des ventes et achats du jour, de la semaine et du mois",
        text: "Des chiffres clairs chaque soir : ce que vous avez vendu, acheté et gagné.",
        points: [
          "Ventes et achats du jour, de la semaine et du mois, espèces, carte et crédit",
          "Marge brute, trésorerie et capital",
          "Rapport de fin de journée (Z) et clôture de caisse",
          "Journal : qui a fait quoi, quand et depuis quel appareil",
        ],
      },
    ],
  },
  more: {
    title: "D'autres écrans",
    items: [
      { src: "phone-pos", text: "La caisse : recherche, catégories et marge en un geste" },
      { src: "phone-receipt", text: "La facture après la vente, prête à imprimer ou partager" },
      { src: "phone-recall", text: "Rappel par code : un produit, un client ou un fournisseur par un numéro court" },
      { src: "phone-shops", text: "Les magasins : chacun avec ses ventes, son stock et sa boutique en ligne" },
      { src: "phone-invoice", text: "Réglages de la facture avec un aperçu qui suit la saisie" },
    ],
  },
  segments: {
    title: "Pour chaque type de magasin",
    sub: "Unités, prix et manières de vendre s'adaptent à ce que vous vendez.",
    items: [
      { emoji: "🧱", name: "Matériaux de construction", text: "Ciment au sac ou au kilo, fer à la barre, crédit des entrepreneurs." },
      { emoji: "🛒", name: "Épicerie", text: "Vente rapide au code-barres, crédit du quartier, alertes de rupture." },
      { emoji: "🌴", name: "Dattes et fruits secs", text: "Au carton, au kilo ou au montant demandé." },
      { emoji: "🌸", name: "Parfums et herboristerie", text: "Au millilitre, au gramme ou au flacon, marge par produit." },
      { emoji: "👕", name: "Vêtements et tissus", text: "Tailles et couleurs, tissu au mètre." },
      { emoji: "📱", name: "Téléphones et accessoires", text: "Numéro de série de chaque téléphone, garantie sur la facture." },
      { emoji: "📚", name: "Librairies", text: "Des milliers d'articles au code-barres, vente en gros aux écoles." },
      { emoji: "🥖", name: "Boulangeries et cafés", text: "Vente rapide sur plusieurs factures ouvertes à la fois." },
    ],
  },
  steps: {
    title: "Démarrez en trois étapes",
    items: [
      { title: "Téléchargez l'application ou ouvrez le site", text: "Application Android, logiciel Windows, ou n'importe quel navigateur, iPhone compris." },
      { title: "Créez le compte du propriétaire", text: "Avec votre e-mail, puis confirmez-le. Parcourez tous les écrans avec les données de démonstration." },
      { title: "Activez le premier mois à {first}", text: "Par PayPal ou carte bancaire, puis commencez avec votre vrai magasin sur tous vos appareils." },
    ],
  },
  pricing: {
    title: "Un prix clair, sans surprise",
    sub: "Tout dans un seul abonnement. Pas de prix par appareil, par employé ni par facture.",
    firstLabel: "Premier mois",
    thenLabel: "Puis chaque mois",
    perMonth: "par mois",
    includesTitle: "Inclus",
    includes: [
      "Toutes les fonctions, produits, factures et clients illimités",
      "Tous vos appareils : téléphone, tablette, ordinateur, site",
      "Comptes employés et plusieurs magasins",
      "Chaque amélioration arrive toute seule",
    ],
    howTitle: "Comment marche l'abonnement",
    how: [
      "Vous payez mois par mois, sans prélèvement automatique",
      "Un rappel cinq jours avant la fin du mois",
      "Un mois payé en avance commence après le dernier jour du mois en cours",
      "Sans paiement à la fin du mois, le système s'arrête ; vos données restent gardées et reviennent dès le paiement",
    ],
    usd: "Le montant est débité en dollars (environ {firstUsd} le premier mois et {monthlyUsd} par mois) car PayPal n'accepte pas le dirham ; votre banque convertit.",
    cta: "Commencer",
  },
  download: {
    title: "Télécharger le système",
    sub: "La même application sur chaque appareil ; vos données vous suivent.",
    android: "Application Android",
    androidNote: "Fichier APK pour téléphone et tablette",
    windows: "Logiciel Windows",
    windowsNote: "Installateur pour Windows 10 et 11",
    portable: "Version portable sans installation",
    web: "Ouvrir dans le navigateur",
    webNote: "iPhone, Mac et tout ordinateur",
    tip: "Première fois sur Android : autorisez l'installation depuis cette source quand le téléphone le demande.",
  },
  faq: {
    title: "Les questions des commerçants",
    items: [
      { q: "Fonctionne-t-il sans internet ?", a: "Oui. Vous vendez et notez le crédit et les achats sans internet ; l'appareil garde tout et l'envoie tout seul au retour de la connexion. Seule la première connexion sur un nouvel appareil a besoin d'internet." },
      { q: "Puis-je l'essayer avant de payer ?", a: "Oui. Téléchargez l'application, créez votre compte et parcourez tous les écrans avec un magasin de démonstration. Aucune opération n'est enregistrée tant que l'abonnement n'est pas actif." },
      { q: "Combien ça coûte ?", a: "{first} le premier mois, puis {monthly} par mois. Aucun supplément par appareil, employé ou magasin." },
      { q: "Comment payer ?", a: "Depuis la page d'abonnement, par PayPal avec votre solde ou votre carte bancaire. L'équivalent est débité en dollars et l'abonnement s'active sur tous vos appareils en quelques instants." },
      { q: "Que se passe-t-il si je ne paie pas le mois suivant ?", a: "Un rappel arrive cinq jours avant la fin. Si le mois se termine sans paiement, le système s'arrête sur tous les appareils, en ligne et hors ligne. Rien n'est supprimé : tout revient dès le paiement." },
      { q: "L'abonnement se renouvelle-t-il tout seul ?", a: "Non. Vous payez vous-même chaque mois, quand vous voulez ; rien n'est débité sans que vous appuyiez sur « Payer »." },
      { q: "Qui voit mes données ?", a: "Vous, et vos employés selon les droits que vous leur donnez. Les données de chaque magasin sont dans un compte privé sur les serveurs de Google (Firebase) en Europe, et les règles de sécurité interdisent à tout autre compte de les lire." },
      { q: "Sur combien d'appareils ?", a: "Tous vos appareils : téléphones, tablettes, ordinateurs et le site, sur les mêmes données au même moment." },
      { q: "Fonctionne-t-il avec un lecteur de codes-barres et une imprimante ?", a: "Oui : lecteur USB ou Bluetooth, caméra du téléphone, imprimantes de tickets 58 et 80 mm." },
      { q: "Puis-je ajouter des employés ?", a: "Oui, sans limite. Chaque employé a son nom d'utilisateur, son mot de passe et ses droits, et ne voit que ses factures." },
      { q: "Convient-il à une quincaillerie ou à un vendeur de dattes ?", a: "Oui : vente au sac, au kilo, au carton ou au montant, crédit des clients et entrepreneurs, relevés de compte." },
      { q: "Fonctionne-t-il sur iPhone ?", a: "Oui, dans le navigateur, et vous pouvez l'ajouter à l'écran d'accueil comme une application." },
      { q: "Mes produits sont dans Excel, puis-je les importer ?", a: "Oui, depuis un fichier CSV (enregistré par Excel), et vous pouvez les exporter quand vous voulez." },
      { q: "En quelles langues ?", a: "Arabe, français, anglais, espagnol, portugais et turc, en dirhams ou dans une autre monnaie." },
    ],
  },
  final: {
    title: "Essayez-le aujourd'hui dans votre magasin",
    sub: "Créez votre compte en une minute, parcourez tout le système, puis activez le premier mois à {first}.",
    cta: "Créer mon compte",
  },
  footer: { made: "Fait à Tétouan, Maroc", rights: "Tous droits réservés", product: "Tahiro POS", pay: "Page d'abonnement" },
};

const en: SiteCopy = {
  meta: {
    title: "Tahiro POS | Point of sale and shop management for Moroccan shops",
    description:
      "Shop software on phone and computer, online and offline: sell by piece, weight or amount, customer credit and supplier debts, stock, invoices, workers and several shops. First month {first}, then {monthly} a month.",
    keywords: ["POS Morocco", "point of sale app", "shop management software", "customer credit ledger", "inventory app Android", "offline POS", "Tahiro POS"],
  },
  nav: { features: "Features", video: "Video", pricing: "Price", download: "Download", faq: "Questions", open: "Open the app", menu: "Menu" },
  hero: {
    title: "The shop software that sells the way you do",
    sub:
      "Sell dates by the box, by the kilo or \"10 dirhams' worth\", keep your customers' credit, and know your capital and profit every day. On phone and computer together, and it keeps working without internet.",
    cta: "Create your account and look around",
    cta2: "Watch the video",
    note: "The preview is free. First month {first}, then {monthly} a month, no commitment.",
    facts: ["Works offline", "Phone, computer and website on the same data", "Customer credit and supplier debts without a notebook"],
  },
  ticket: {
    head: "Subscription ticket",
    rows: [
      ["First month", "{first}"],
      ["Then each month", "{monthly}"],
      ["Products and invoices", "unlimited"],
      ["Devices", "all of them"],
      ["Internet", "not required"],
    ],
    foot: "Pay month by month with PayPal or a bank card",
  },
  video: {
    title: "See it working",
    sub: "Short videos recorded on a phone, with the demo shop.",
    items: [
      { id: "sale", title: "A cash sale in seconds", text: "Pick the items, type what the customer hands you: the change shows and the invoice prints." },
      { id: "dates", title: "Dates: a box, a kilo or an amount", text: "A box at 145, a kilo at 45, or \"10 dirhams' worth\": the weight is worked out for you." },
      { id: "coupon", title: "Next-visit discount", text: "The invoice carries a barcoded coupon. Next time it is scanned and the discount applies once." },
      { id: "debts", title: "Credit without a notebook", text: "Each customer's statement in a moment, and a part payment that lowers the debt at once." },
    ],
  },
  features: {
    title: "Everything your shop needs, in detail",
    sub: "These are the real screens. Everything shown works today.",
    items: [
      {
        id: "pos", title: "A fast till", desk: "desk-pos", phone: "phone-cart",
        alt: "Tahiro POS sales screen: products, invoice and total",
        text: "Built for a busy cashier: one tap, or the keyboard.",
        points: [
          "Several invoices open at once for several customers",
          "Barcode scanner (USB or Bluetooth) or the phone's camera",
          "Type the amount on the computer keyboard or on screen, the change shows at once",
          "Cash, card, credit or mixed payment on the same invoice",
          "Shortcuts: F2 new invoice, F9 cash, F8 sale on credit",
          "Invoices printed on 58 or 80 mm, or sent on WhatsApp",
        ],
      },
      {
        id: "units", title: "By piece, weight or amount", phone: "phone-chooser",
        alt: "Choosing how to sell dates: by the box, by the kilo or by amount",
        text: "Every product sells the way it sells in your shop, to the cent.",
        points: [
          "Dates: the box (5 kg) at 145, the kilo at 45, or the amount the customer asks for",
          "Cement by the bag or the kilo, fabric by the metre, perfume by the millilitre",
          "Every unit: piece, kilo, gram, litre, metre, box, bag, dozen…",
          "Wholesale price and margin suggested for you",
        ],
      },
      {
        id: "credit", title: "Customer credit and supplier debts", desk: "desk-ledger", phone: "phone-ledger",
        alt: "Credit ledger: each customer's balance, limit and debt age",
        text: "No more notebook that gets lost. Every dirham owed to you, and every dirham you owe, in front of you.",
        points: [
          "Each customer's balance, credit limit and an alert above it",
          "A detailed statement for each customer and supplier, printed or sent",
          "Part or full payments; paying more than the invoice lowers the old debt",
          "Debt age: up to 30 days, 31 to 60, over 60",
          "What you owe each supplier, paid and left to pay",
        ],
      },
      {
        id: "purchases", title: "Purchases, and supplier invoices read from a photo", phone: "phone-purchases",
        alt: "Purchase history and supplier invoices",
        text: "Take a photo of the supplier's invoice: the system suggests its lines for you to check and save.",
        points: [
          "Lines, quantities and prices read from the photo",
          "Stock and purchase price updated by themselves",
          "Pay the supplier in cash, by bank or on credit",
          "The supplier's invoice number and date kept with each purchase",
        ],
      },
      {
        id: "stock", title: "Stock and barcodes", phone: "phone-inventory",
        alt: "Stock screen: value, alerts and barcodes",
        text: "Know what you have, what is running out and what is about to expire.",
        points: [
          "Alerts for items below their minimum",
          "Barcode label printing",
          "Expiry dates, and serial numbers for phones and devices",
          "Stock value at cost and at selling price",
          "Import and export products as CSV (Excel)",
        ],
      },
      {
        id: "team", title: "Workers and shops", phone: "phone-staff",
        alt: "Worker accounts and the store code they sign in with",
        text: "Each worker with his own account and permissions, each shop with its stock.",
        points: [
          "An account per worker: user name, password and your store code",
          "Permissions per worker: selling, credit, purchases, expenses, returns, deleting",
          "A worker sees only his own invoices, never your profit",
          "Several shops in one account, with separate stock or a shared catalogue",
          "Each worker's performance: sales, invoices, commission",
        ],
      },
      {
        id: "invoice", title: "An invoice in your shop's name, and a discount that brings customers back", phone: "phone-coupon",
        alt: "Invoice with a barcoded next-visit discount coupon",
        text: "Title, offers and a thank-you line: every invoice becomes a reason to come back.",
        points: [
          "Invoice title, address, offers and thank-you message",
          "A next-visit discount for keeping the invoice, at several levels",
          "A coupon works once and has an expiry date",
          "Scanned or typed, and any worker can apply it",
        ],
      },
      {
        id: "reports", title: "Reports and profit", desk: "desk-reports", phone: "phone-reports",
        alt: "Sales and purchases summary for the day, week and month",
        text: "Clear numbers every evening: what you sold, bought and earned.",
        points: [
          "Sales and purchases of the day, week and month, cash, card and credit",
          "Gross profit, cash and capital",
          "End-of-day report (Z) and closing the till",
          "Audit log: who did what, when and on which device",
        ],
      },
    ],
  },
  more: {
    title: "More screens",
    items: [
      { src: "phone-pos", text: "The till: search, categories and margin in one tap" },
      { src: "phone-receipt", text: "The invoice after a sale, ready to print or share" },
      { src: "phone-recall", text: "Recall by code: a product, customer or supplier by a short number" },
      { src: "phone-shops", text: "Shops: each with its sales, stock and public storefront" },
      { src: "phone-invoice", text: "Invoice settings with a preview that follows your typing" },
    ],
  },
  segments: {
    title: "For every kind of shop",
    sub: "Units, prices and ways of selling fit what you sell.",
    items: [
      { emoji: "🧱", name: "Building materials", text: "Cement by the bag or kilo, steel by the bar, credit for contractors." },
      { emoji: "🛒", name: "Grocery", text: "Fast barcode sales, neighbourhood credit, out-of-stock alerts." },
      { emoji: "🌴", name: "Dates and dried fruit", text: "By the box, by the kilo or by the amount asked." },
      { emoji: "🌸", name: "Perfume and spices", text: "By the millilitre, gram or bottle, margin per product." },
      { emoji: "👕", name: "Clothes and fabric", text: "Sizes and colours, fabric by the metre." },
      { emoji: "📱", name: "Phones and accessories", text: "A serial number for each phone, warranty on the invoice." },
      { emoji: "📚", name: "Bookshops", text: "Thousands of barcoded items, wholesale for schools." },
      { emoji: "🥖", name: "Bakeries and cafés", text: "Fast sales on several open invoices at once." },
    ],
  },
  steps: {
    title: "Start in three steps",
    items: [
      { title: "Download the app or open the website", text: "Android app, Windows program, or any browser, iPhone included." },
      { title: "Create the owner account", text: "With your e-mail, then confirm it. Look through every screen with the demo data." },
      { title: "Turn on the first month for {first}", text: "With PayPal or a bank card, then start with your real shop on all your devices." },
    ],
  },
  pricing: {
    title: "A clear price, no surprises",
    sub: "Everything in one subscription. No price per device, per worker or per invoice.",
    firstLabel: "First month",
    thenLabel: "Then each month",
    perMonth: "a month",
    includesTitle: "Included",
    includes: [
      "Every feature, unlimited products, invoices and customers",
      "All your devices: phone, tablet, computer, website",
      "Worker accounts and several shops",
      "Every improvement reaches you by itself",
    ],
    howTitle: "How the subscription works",
    how: [
      "You pay month by month; your card is never charged automatically",
      "A reminder five days before the end of the month",
      "A month paid early starts after the last day of the current one",
      "Unpaid at the end of the month, the system stops; your data is kept and comes back as soon as you pay",
    ],
    usd: "The amount is charged in US dollars (about {firstUsd} the first month and {monthlyUsd} a month) because PayPal does not take dirhams; your bank converts it.",
    cta: "Start now",
  },
  download: {
    title: "Download",
    sub: "The same app on every device; your data follows you.",
    android: "Android app",
    androidNote: "APK file for phone and tablet",
    windows: "Windows program",
    windowsNote: "Installer for Windows 10 and 11",
    portable: "Portable version, no installation",
    web: "Open in the browser",
    webNote: "iPhone, Mac and any computer",
    tip: "First time on Android: allow installing apps from this source when the phone asks.",
  },
  faq: {
    title: "Questions shop owners ask",
    items: [
      { q: "Does it work without internet?", a: "Yes. You sell and record credit and purchases offline; the device keeps everything and sends it by itself when the connection is back. Only the first sign-in on a new device needs the internet." },
      { q: "Can I try it before paying?", a: "Yes. Download the app, create your account and look through every screen with a demo shop. Nothing is saved until the subscription is on." },
      { q: "How much is it?", a: "{first} the first month, then {monthly} a month. Nothing extra for devices, workers or shops." },
      { q: "How do I pay?", a: "On the subscription page, with PayPal using your balance or your bank card. The equivalent is charged in dollars and every device of your shop opens a moment later." },
      { q: "What if I don't pay the next month?", a: "A reminder comes five days before the end. If the month ends unpaid, the system stops on every device, online and offline. Nothing is deleted: everything comes back as soon as you pay." },
      { q: "Does it renew automatically from my card?", a: "No. You pay each month yourself, when you want; nothing is charged unless you press \"Pay\"." },
      { q: "Who sees my data?", a: "You, and your workers within the permissions you give them. Each shop's data is in its own private account on Google's servers (Firebase) in Europe, and the security rules stop every other account from reading it." },
      { q: "On how many devices?", a: "All your devices: phones, tablets, computers and the website, on the same data at the same moment." },
      { q: "Does it work with a barcode scanner and a printer?", a: "Yes: USB or Bluetooth scanners, the phone's camera, and 58 and 80 mm receipt printers." },
      { q: "Can I add workers?", a: "Yes, as many as you like. Each has a user name, a password and permissions, and sees only his own invoices." },
      { q: "Is it right for a building-materials shop or a dates seller?", a: "Yes: selling by the bag, kilo, box or amount, credit for customers and contractors, account statements." },
      { q: "Does it work on iPhone?", a: "Yes, in the browser, and you can add it to the home screen like an app." },
      { q: "My products are in Excel. Can I bring them in?", a: "Yes, from a CSV file (Excel saves one), and you can export them whenever you want." },
      { q: "Which languages?", a: "Arabic, French, English, Spanish, Portuguese and Turkish, in dirhams or another currency." },
    ],
  },
  final: {
    title: "Try it in your shop today",
    sub: "Create your account in a minute, look through the whole system, then turn on the first month for {first}.",
    cta: "Create my account",
  },
  footer: { made: "Made in Tetouan, Morocco", rights: "All rights reserved", product: "Tahiro POS", pay: "Subscription page" },
};

export const SITE_COPY: Record<SiteLang, SiteCopy> = { ar, fr, en };
