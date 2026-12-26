/**
 * The refund policy and the privacy policy (/refund, /privacy, with /fr and /en), required by
 * PayPal's user agreement and, for the privacy policy, by Moroccan law 09-08.
 * Everything here describes what the system really does; change these words with the code.
 * The contacts (WhatsApp, support e-mail) come from the platform page (platform/config), read by
 * components/site/LivePrices.tsx, so no address is written in the repository.
 */
import type { Metadata } from "next";
import { SITE_LANGS, type SiteLang } from "@/lib/site";
import { HREFLANG } from "@/lib/site-seo";
import { LEGAL_LINKS, legalPath, type LegalDocId, type LegalLinks } from "@/lib/site-legal-links";

export { LEGAL_DOCS, LEGAL_LINKS, legalHref, legalLang, legalPath, type LegalDocId } from "@/lib/site-legal-links";

/** When these words last changed (change it with them). */
export const LEGAL_UPDATED = "2026-12-26";

/** The receipt number of the declaration to the CNDP, once there is one (shown on the privacy page). */
export const CNDP_RECEIPT = "";

export type LegalSection = { title: string; p?: string[]; list?: string[] };
export type LegalText = { title: string; description: string; intro: string; sections: LegalSection[] };
export type LegalCopy = {
  updated: string;
  contactTitle: string;
  contactText: string;
  whatsapp: string;
  cndp: string;
  links: LegalLinks;
  docs: Record<LegalDocId, LegalText>;
};

const ar: LegalCopy = {
  updated: "آخر تعديل: 26 ديسمبر 2026",
  contactTitle: "للتواصل",
  contactText: "لأي سؤال عن بياناتك أو اشتراكك، أو لطلب استرداد:",
  whatsapp: "واتساب",
  cndp: "رقم وصل التصريح لدى اللجنة الوطنية لمراقبة حماية المعطيات ذات الطابع الشخصي: {n}",
  links: LEGAL_LINKS.ar,
  docs: {
    privacy: {
      title: "سياسة الخصوصية",
      description: "ما يجمعه طاهيرو تاجر من بيانات، ولماذا، ومن يعالجها معنا، ومدة حفظها، وحقوقك فيها طبقًا للقانون 09-08.",
      intro:
        "تشرح هذه الصفحة ما يجمعه نظام «طاهيرو تاجر» (Tahiro POS) من بيانات حين تستعمل الموقع أو تطبيق أندرويد أو برنامج Windows، ولماذا نجمعه، ومن يعالجه معنا، وكيف تمارس حقوقك.",
      sections: [
        {
          title: "المسؤول عن بياناتك",
          p: ["المسؤول عن معالجة البيانات هو Ahmed Bakkali Tahiri، صاحب «طاهيرو تاجر»، في تطوان بالمغرب. تجد وسائل التواصل في آخر هذه الصفحة."],
        },
        {
          title: "ما نجمعه",
          list: [
            "حساب صاحب المحل: البريد الإلكتروني وكلمة السر. تحفظ كلمةَ السر خدمةُ Firebase Authentication من Google، ولا نطّلع عليها.",
            "حسابات العمال: اسم العامل واسم دخوله وصلاحياته، والعمليات التي يسجّلها.",
            "بيانات المحل التي تُدخلها: المنتجات والأثمان والمخزون، والمبيعات والفواتير والمشتريات، والموردون والزبائن (الاسم والهاتف إن أدخلتهما)، والديون والمصاريف، وإعدادات الفاتورة والقسائم.",
            "الاشتراك والدفع: مدة الاشتراك، والمبالغ وتواريخها، ورقم الطلب ورقم العملية لدى PayPal، وبريد حساب PayPal الذي دفعت به. لا تصلنا بيانات بطاقتك البنكية، فأنت تُدخلها في نافذة PayPal.",
            "صور فواتير الموردين: بالقراءة على الجهاز تبقى الصورة في جهازك. وبالقراءة الذكية تُرسَل إلى Google (نموذج Gemini عبر Firebase AI Logic) لقراءتها في ذلك الطلب. لا يحفظ النظام الصورة، بل البيانات التي تراجعها وتؤكدها.",
            "بيانات تقنية: نستعمل في التطبيق Google Analytics for Firebase لنعرف كيف يُستعمل النظام، كالشاشات المفتوحة ونوع الجهاز والبلد التقريبي. وتُحمَّل الخطوط من Google Fonts. ولا تُستعمل خدمة reCAPTCHA من Google إلا مع القراءة الذكية للفواتير، لحماية الخدمة من الاستعمال الآلي.",
            "على جهازك: يحفظ التطبيق نسخة من بيانات محلك ليعمل دون إنترنت، ويحفظ لغتك ومظهرك المفضّلين.",
          ],
        },
        {
          title: "صفحة المتجر العامة",
          p: [
            "لكل محل مفتوح صفحة متجر عامة، يراها كل من يفتح رابطها: اسم المحل، وهاتفه وعنوانه إن أدخلتهما، والمنتجات النشطة بثمن البيع، وهل هي متوفرة. لا تظهر فيها أثمان الشراء ولا الموردون ولا الأرباح ولا كميات المخزون.",
          ],
        },
        {
          title: "لماذا نستعمل بياناتك",
          list: [
            "لتشغيل النظام: البيع والحسابات والتقارير، ومزامنة بيانات محلك بين أجهزتك.",
            "لإدارة الاشتراك: التحقق من الدفع مع PayPal، وتذكيرك بقرب نهاية المدة، وإيقاف النظام حين تنتهي دون دفع.",
            "للرد عليك حين تتواصل معنا.",
            "لتحسين النظام، بإحصاءات الاستعمال.",
          ],
          p: ["لا نبيع بياناتك، ولا نستعمل بياناتك ولا بيانات دفعك للتسويق دون موافقتك."],
        },
        {
          title: "من يعالج البيانات معنا",
          list: [
            "Google (Firebase): الحسابات، وقاعدة البيانات، والاستضافة، والإحصاءات، والقراءة الذكية للفواتير، والخطوط.",
            "PayPal: الدفع. وما تُدخله في نافذة PayPal تحكمه سياسة الخصوصية لدى PayPal.",
            "Supabase: يشغّل خادم الدفع الذي يتحقق من الدفعات لدى PayPal. لا يحفظ قاعدة بيانات للزبائن، وقد تحمل سجلاته التقنية معرّفات الدفعة مدة قصيرة.",
            "GitHub: يستضيف ملفات تحميل تطبيق أندرويد وبرنامج Windows.",
            "واتساب: إن راسلتنا عليه.",
          ],
          p: ["قد تكون خوادم هذه الشركات خارج المغرب. ولا نعطي بياناتك لغيرها إلا إذا فرض القانون ذلك."],
        },
        {
          title: "بيانات زبائنك وعمالك",
          p: ["حين تُدخل في النظام بيانات زبائنك أو عمالك، فأنت المسؤول عنها أمامهم، ونحن نعالجها لحسابك لتشغيل النظام فقط. أخبرهم بذلك، ولا تُدخل إلا ما يلزم عملك."],
        },
        {
          title: "مدة الحفظ",
          list: [
            "نحفظ بيانات حسابك ومحلك ما دام حسابك قائمًا. وإن انتهى الاشتراك يتوقف النظام، لكن بياناتك تبقى لتعود إليها حين تدفع.",
            "تستطيع أن تطلب حذف حسابك وبيانات محلك في أي وقت.",
            "نحفظ سجلات الدفع المدة التي يفرضها القانون للوثائق المحاسبية.",
          ],
        },
        {
          title: "حماية البيانات",
          p: ["الاتصال مشفّر (HTTPS). وقواعد الحماية في قاعدة البيانات تمنع أي حساب من قراءة بيانات محل غيره، والعامل لا يرى إلا ما تسمح له به. ومفاتيح PayPal محفوظة في خادم الدفع، لا في التطبيق."],
        },
        {
          title: "حقوقك",
          p: [
            "طبقًا للقانون رقم 09.08 المتعلق بحماية الأشخاص الذاتيين تجاه معالجة المعطيات ذات الطابع الشخصي، لك أن تطّلع على بياناتك، وأن تصحّحها أو تطلب حذفها، وأن تعترض على معالجتها لسبب مشروع. راسلنا بطلبك، ولك أيضًا أن تشتكي إلى اللجنة الوطنية لمراقبة حماية المعطيات ذات الطابع الشخصي (CNDP).",
          ],
        },
        { title: "الأطفال", p: ["النظام موجّه لأصحاب المحلات وعمالهم، لا للأطفال."] },
        { title: "تغيير هذه السياسة", p: ["إن غيّرنا هذه السياسة، نحدّث تاريخ آخر تعديل في أعلى الصفحة."] },
      ],
    },
    refund: {
      title: "سياسة الاسترداد والإلغاء",
      description: "ما تدفع مقابله في اشتراك طاهيرو تاجر، ومتى نرد المبلغ وكيف، وكيف تتوقف عن الاشتراك.",
      intro: "تشرح هذه الصفحة ما تدفع مقابله في اشتراك «طاهيرو تاجر»، ومتى نرد لك المبلغ، وكيف تطلب ذلك.",
      sections: [
        {
          title: "ما تدفع مقابله",
          p: [
            "تدفع مقابل استعمال النظام كاملًا، على كل أجهزة محلك، طوال المدة المدفوعة: شهر واحد، أو سنة في الاشتراك السنوي.",
            "يكون الدفع عبر PayPal، برصيدك أو ببطاقتك البنكية، ويُخصم بالدولار الأمريكي لأن PayPal لا يقبل الدرهم.",
          ],
        },
        { title: "جرّب قبل أن تدفع", p: ["المعاينة مجانية: أنشئ حسابك وتجوّل في كل الشاشات بمحل تجريبي قبل أي دفع."] },
        {
          title: "لا تجديد تلقائي",
          p: [
            "لا يُخصم أي مبلغ إلا حين تضغط «ادفع» بنفسك. ولإيقاف الاشتراك لا تحتاج إلى إلغاء: يكفي ألا تدفع الشهر الموالي.",
            "حين تنتهي المدة دون دفع، يتوقف النظام على كل الأجهزة، ولا تُحذف بياناتك: يعود كل شيء فور الدفع.",
          ],
        },
        {
          title: "متى نرد المبلغ كاملًا",
          list: [
            "إن دفعتَ مرتين عن المدة نفسها.",
            "إن خُصم المبلغ ولم يُفعَّل اشتراكك، ولم نستطع تفعيله خلال يومين من تواصلك معنا.",
            "إن منعك خلل من جهتنا من استعمال النظام، ولم نُصلحه خلال 7 أيام من إخبارك لنا.",
          ],
          p: ["اطلب الاسترداد خلال 14 يومًا من تاريخ الدفع."],
        },
        {
          title: "في غير هذه الحالات",
          p: ["لا نرد ثمن المدة بعد تفعيلها، لأن المعاينة المجانية تتيح لك التجربة قبل الدفع. وننظر في كل حالة خاصة على حدة."],
        },
        {
          title: "كيف تطلب الاسترداد",
          p: ["راسلنا بوسيلة من وسائل التواصل في آخر هذه الصفحة، واذكر بريد حسابك ورقم العملية لدى PayPal، وتجده في رسالة PayPal التي وصلتك بعد الدفع."],
        },
        {
          title: "كيف يصلك المبلغ",
          list: [
            "نرد المبلغ كاملًا بالدولار عبر PayPal، إلى وسيلة الدفع نفسها.",
            "قد يختلف المبلغ بالدرهم في كشف بطاقتك بسبب سعر الصرف ورسوم بنكك، ومدة ظهوره تتوقف على PayPal وبنكك.",
            "بعد الاسترداد الكامل، تُحذف المدة المدفوعة من اشتراكك.",
            "الدفعات اليدوية، نقدًا أو بتحويل، تُرد بالطريقة التي دُفعت بها، في الحالات نفسها.",
          ],
        },
        { title: "حقوقك الأخرى", p: ["لا تحدّ هذه السياسة من حقوقك لدى PayPal، ولا من حقوقك بحكم القانون."] },
      ],
    },
  },
};

const fr: LegalCopy = {
  updated: "Dernière modification : 26 décembre 2026",
  contactTitle: "Nous contacter",
  contactText: "Pour toute question sur vos données ou votre abonnement, ou pour demander un remboursement :",
  whatsapp: "WhatsApp",
  cndp: "Récépissé de déclaration auprès de la CNDP : {n}",
  links: LEGAL_LINKS.fr,
  docs: {
    privacy: {
      title: "Politique de confidentialité",
      description: "Les données que Tahiro POS collecte, pourquoi, qui les traite avec nous, combien de temps nous les gardons et vos droits selon la loi 09-08.",
      intro:
        "Cette page explique quelles données le système « Tahiro POS » (طاهيرو تاجر) collecte lorsque vous utilisez le site, l'application Android ou le programme Windows, pourquoi nous les collectons, qui les traite avec nous et comment exercer vos droits.",
      sections: [
        {
          title: "Responsable du traitement",
          p: ["Le responsable du traitement est Ahmed Bakkali Tahiri, éditeur de Tahiro POS, à Tétouan (Maroc). Les moyens de nous contacter se trouvent en bas de cette page."],
        },
        {
          title: "Ce que nous collectons",
          list: [
            "Compte du propriétaire du magasin : adresse e-mail et mot de passe. Le mot de passe est conservé par Firebase Authentication de Google ; nous n'y avons pas accès.",
            "Comptes des employés : nom de l'employé, identifiant de connexion, permissions et opérations qu'il enregistre.",
            "Données du magasin que vous saisissez : produits, prix et stock, ventes, factures et achats, fournisseurs et clients (nom et téléphone si vous les saisissez), crédits et dépenses, réglages de facture et coupons.",
            "Abonnement et paiement : durée de l'abonnement, montants et dates, numéros de commande et de transaction PayPal, adresse e-mail du compte PayPal qui a payé. Nous ne recevons jamais les données de votre carte : vous les saisissez dans la fenêtre de PayPal.",
            "Photos de factures fournisseurs : avec la lecture sur l'appareil, la photo reste sur votre appareil. Avec la lecture intelligente, elle est envoyée à Google (modèle Gemini via Firebase AI Logic) pour cette seule lecture. Le système ne garde pas la photo, seulement les données que vous vérifiez et confirmez.",
            "Données techniques : dans l'application, nous utilisons Google Analytics for Firebase pour savoir comment le système est utilisé (écrans ouverts, type d'appareil, pays approximatif). Les polices sont chargées depuis Google Fonts. reCAPTCHA de Google n'est utilisé qu'avec la lecture intelligente des factures, pour protéger le service des abus automatisés.",
            "Sur votre appareil : l'application garde une copie des données du magasin pour fonctionner sans Internet, ainsi que votre langue et votre thème.",
          ],
        },
        {
          title: "Page publique du magasin",
          p: [
            "Chaque magasin ouvert a une page publique, visible par toute personne qui ouvre son lien : le nom du magasin, son téléphone et son adresse si vous les avez saisis, et les produits actifs avec leur prix de vente et leur disponibilité. Les prix d'achat, les fournisseurs, les marges et les quantités en stock n'y apparaissent jamais.",
          ],
        },
        {
          title: "Pourquoi nous utilisons vos données",
          list: [
            "Faire fonctionner le système : ventes, comptes, rapports, et synchronisation du magasin entre vos appareils.",
            "Gérer l'abonnement : vérifier le paiement avec PayPal, vous rappeler la fin de la période, arrêter le système quand elle se termine sans paiement.",
            "Vous répondre quand vous nous contactez.",
            "Améliorer le système grâce aux statistiques d'utilisation.",
          ],
          p: ["Nous ne vendons pas vos données et n'utilisons ni vos données ni vos données de paiement pour du marketing sans votre accord."],
        },
        {
          title: "Qui traite les données avec nous",
          list: [
            "Google (Firebase) : comptes, base de données, hébergement, statistiques, lecture intelligente des factures et polices.",
            "PayPal : paiement. Ce que vous saisissez dans la fenêtre de PayPal relève de la politique de confidentialité de PayPal.",
            "Supabase : fait fonctionner le serveur de paiement qui vérifie les paiements auprès de PayPal. Il ne garde pas de base de clients ; ses journaux techniques peuvent contenir les identifiants d'un paiement pendant une courte durée.",
            "GitHub : héberge les fichiers à télécharger de l'application Android et du programme Windows.",
            "WhatsApp : si vous nous écrivez par ce moyen.",
          ],
          p: ["Les serveurs de ces sociétés peuvent se trouver hors du Maroc. Nous ne donnons vos données à personne d'autre, sauf si la loi l'exige."],
        },
        {
          title: "Données de vos clients et de vos employés",
          p: ["Quand vous saisissez dans le système les données de vos clients ou de vos employés, vous en êtes responsable envers eux ; nous les traitons pour votre compte, uniquement pour faire fonctionner le système. Informez-les, et ne saisissez que ce dont votre activité a besoin."],
        },
        {
          title: "Durée de conservation",
          list: [
            "Nous gardons les données de votre compte et de votre magasin tant que le compte existe. Si l'abonnement se termine, le système s'arrête mais vos données restent, pour les retrouver dès le paiement.",
            "Vous pouvez demander à tout moment la suppression de votre compte et des données de votre magasin.",
            "Les enregistrements de paiement sont conservés pendant la durée imposée par la loi pour les documents comptables.",
          ],
        },
        {
          title: "Sécurité",
          p: ["Les échanges sont chiffrés (HTTPS). Les règles de sécurité de la base de données empêchent tout compte de lire les données d'un autre magasin, et un employé ne voit que ce que vous lui autorisez. Les clés PayPal sont gardées sur le serveur de paiement, jamais dans l'application."],
        },
        {
          title: "Vos droits",
          p: [
            "Conformément à la loi n° 09-08 relative à la protection des personnes physiques à l'égard du traitement des données à caractère personnel, vous pouvez accéder à vos données, les rectifier ou en demander la suppression, et vous opposer à leur traitement pour un motif légitime. Écrivez-nous ; vous pouvez aussi saisir la Commission nationale de contrôle de la protection des données à caractère personnel (CNDP).",
          ],
        },
        { title: "Enfants", p: ["Le système s'adresse aux commerçants et à leurs employés, pas aux enfants."] },
        { title: "Modifications", p: ["Si nous modifions cette politique, nous mettons à jour la date de dernière modification en haut de la page."] },
      ],
    },
    refund: {
      title: "Politique de remboursement et d'annulation",
      description: "Ce que couvre l'abonnement Tahiro POS, quand et comment nous remboursons, et comment arrêter l'abonnement.",
      intro: "Cette page explique ce que couvre l'abonnement « Tahiro POS », quand nous vous remboursons et comment le demander.",
      sections: [
        {
          title: "Ce que vous payez",
          p: [
            "Vous payez l'utilisation complète du système, sur tous les appareils de votre magasin, pendant la période payée : un mois, ou un an avec l'abonnement annuel.",
            "Le paiement se fait par PayPal, avec votre solde ou votre carte bancaire, et il est débité en dollars américains car PayPal n'accepte pas le dirham.",
          ],
        },
        { title: "Essayez avant de payer", p: ["L'aperçu est gratuit : créez votre compte et parcourez tous les écrans avec un magasin de démonstration avant tout paiement."] },
        {
          title: "Pas de renouvellement automatique",
          p: [
            "Aucun montant n'est débité si vous n'appuyez pas vous-même sur « Payer ». Pour arrêter l'abonnement, inutile d'annuler : il suffit de ne pas payer le mois suivant.",
            "Quand la période se termine sans paiement, le système s'arrête sur tous les appareils, sans supprimer vos données : tout revient dès le paiement.",
          ],
        },
        {
          title: "Quand nous remboursons la totalité",
          list: [
            "Vous avez payé deux fois pour la même période.",
            "Le montant a été débité mais votre abonnement n'a pas été activé, et nous n'avons pas pu l'activer dans les deux jours suivant votre message.",
            "Un défaut de notre côté vous empêche d'utiliser le système, et nous ne l'avons pas corrigé dans les 7 jours suivant votre signalement.",
          ],
          p: ["Demandez le remboursement dans les 14 jours suivant la date du paiement."],
        },
        {
          title: "Dans les autres cas",
          p: ["Nous ne remboursons pas une période déjà activée, car l'aperçu gratuit vous permet d'essayer avant de payer. Chaque situation particulière est examinée au cas par cas."],
        },
        {
          title: "Comment demander un remboursement",
          p: ["Écrivez-nous par l'un des moyens de contact en bas de cette page, avec l'e-mail de votre compte et le numéro de transaction PayPal, indiqué dans le message que PayPal vous a envoyé après le paiement."],
        },
        {
          title: "Comment le remboursement vous parvient",
          list: [
            "Nous remboursons la totalité en dollars via PayPal, sur le même moyen de paiement.",
            "Le montant en dirhams sur votre relevé peut différer, à cause du taux de change et des frais de votre banque ; le délai dépend de PayPal et de votre banque.",
            "Après un remboursement complet, la période payée est retirée de votre abonnement.",
            "Les paiements manuels, en espèces ou par virement, sont remboursés par le même moyen, dans les mêmes cas.",
          ],
        },
        { title: "Vos autres droits", p: ["Cette politique ne limite ni vos droits auprès de PayPal ni ceux que vous donne la loi."] },
      ],
    },
  },
};

const en: LegalCopy = {
  updated: "Last updated: 26 December 2026",
  contactTitle: "Contact us",
  contactText: "For any question about your data or your subscription, or to ask for a refund:",
  whatsapp: "WhatsApp",
  cndp: "CNDP declaration receipt number: {n}",
  links: LEGAL_LINKS.en,
  docs: {
    privacy: {
      title: "Privacy policy",
      description: "What data Tahiro POS collects, why, who processes it with us, how long we keep it, and your rights under Moroccan law 09-08.",
      intro:
        "This page explains what data the Tahiro POS system (طاهيرو تاجر) collects when you use the website, the Android app or the Windows program, why we collect it, who processes it with us, and how to use your rights.",
      sections: [
        {
          title: "Who is responsible",
          p: ["The data controller is Ahmed Bakkali Tahiri, who publishes Tahiro POS, in Tetouan, Morocco. You will find how to reach us at the bottom of this page."],
        },
        {
          title: "What we collect",
          list: [
            "The shop owner's account: e-mail address and password. The password is kept by Google's Firebase Authentication; we never see it.",
            "Staff accounts: the employee's name, sign-in name, permissions and the operations they record.",
            "The shop data you enter: products, prices and stock, sales, invoices and purchases, suppliers and customers (name and phone number if you enter them), credit, expenses, invoice settings and coupons.",
            "Subscription and payments: subscription period, amounts and dates, PayPal order and transaction numbers, and the e-mail address of the PayPal account that paid. We never receive your card details: you type them in PayPal's window.",
            "Photos of supplier invoices: with reading on the device, the photo stays on your device. With smart reading, it is sent to Google (the Gemini model through Firebase AI Logic) for that one reading. The system does not keep the photo, only the data you check and confirm.",
            "Technical data: in the app we use Google Analytics for Firebase to learn how the system is used (screens opened, type of device, approximate country). Fonts load from Google Fonts. Google reCAPTCHA is used only with smart invoice reading, to protect the service from automated abuse.",
            "On your device: the app keeps a copy of your shop's data so it works without the internet, and remembers your language and theme.",
          ],
        },
        {
          title: "The shop's public page",
          p: [
            "Every open shop has a public page that anyone with its link can see: the shop's name, its phone number and address if you entered them, and the active products with their selling price and whether they are in stock. Purchase prices, suppliers, margins and stock quantities never appear there.",
          ],
        },
        {
          title: "Why we use your data",
          list: [
            "To run the system: sales, accounts, reports, and keeping your shop in sync across your devices.",
            "To manage the subscription: checking payments with PayPal, reminding you before the period ends, and stopping the system when it ends unpaid.",
            "To answer you when you contact us.",
            "To improve the system with usage statistics.",
          ],
          p: ["We do not sell your data, and we do not use your data or your payment data for marketing without your consent."],
        },
        {
          title: "Who processes data with us",
          list: [
            "Google (Firebase): accounts, database, hosting, statistics, smart invoice reading and fonts.",
            "PayPal: payments. What you type in PayPal's window is covered by PayPal's privacy statement.",
            "Supabase: runs the payment server that checks payments with PayPal. It keeps no customer database; its technical logs may hold a payment's identifiers for a short time.",
            "GitHub: hosts the downloads of the Android app and the Windows program.",
            "WhatsApp: if you write to us there.",
          ],
          p: ["These companies' servers may be outside Morocco. We give your data to no one else, unless the law requires it."],
        },
        {
          title: "Your customers' and staff's data",
          p: ["When you enter your customers' or staff's data in the system, you are responsible for it towards them; we process it on your behalf, only to run the system. Tell them, and enter only what your business needs."],
        },
        {
          title: "How long we keep data",
          list: [
            "We keep your account and shop data as long as the account exists. If the subscription ends, the system stops but your data stays, ready for when you pay.",
            "You can ask at any time for your account and your shop's data to be deleted.",
            "Payment records are kept for the period the law sets for accounting documents.",
          ],
        },
        {
          title: "Security",
          p: ["Connections are encrypted (HTTPS). The database's security rules stop any account from reading another shop's data, and an employee sees only what you allow. The PayPal keys are kept on the payment server, never in the app."],
        },
        {
          title: "Your rights",
          p: [
            "Under Moroccan law 09-08 on the protection of individuals with regard to the processing of personal data, you can access your data, correct it or ask for it to be deleted, and object to its processing for a legitimate reason. Write to us; you can also complain to the national commission for the protection of personal data (CNDP).",
          ],
        },
        { title: "Children", p: ["The system is meant for shop owners and their staff, not for children."] },
        { title: "Changes", p: ["If we change this policy, we update the date of the last change at the top of this page."] },
      ],
    },
    refund: {
      title: "Refund and cancellation policy",
      description: "What the Tahiro POS subscription covers, when and how we refund, and how to stop the subscription.",
      intro: "This page explains what the Tahiro POS subscription covers, when we refund you and how to ask for it.",
      sections: [
        {
          title: "What you pay for",
          p: [
            "You pay for full use of the system, on every device of your shop, for the paid period: one month, or one year with the yearly plan.",
            "You pay through PayPal, with your balance or your bank card, and the amount is charged in US dollars because PayPal does not take Moroccan dirhams.",
          ],
        },
        { title: "Try before you pay", p: ["The preview is free: create your account and look through every screen with a demo shop before paying anything."] },
        {
          title: "No automatic renewal",
          p: [
            "Nothing is charged unless you press \"Pay\" yourself. To stop the subscription there is nothing to cancel: just do not pay the next month.",
            "When the period ends unpaid, the system stops on every device, and your data is not deleted: everything comes back as soon as you pay.",
          ],
        },
        {
          title: "When we refund the full amount",
          list: [
            "You paid twice for the same period.",
            "The amount was charged but your subscription was not turned on, and we could not turn it on within two days of your message.",
            "A fault on our side stops you from using the system, and we have not fixed it within 7 days of your report.",
          ],
          p: ["Ask for the refund within 14 days of the payment date."],
        },
        {
          title: "In other cases",
          p: ["We do not refund a period once it has been turned on, because the free preview lets you try before paying. We look at every special situation on its own."],
        },
        {
          title: "How to ask for a refund",
          p: ["Write to us through one of the contacts at the bottom of this page, with your account's e-mail and the PayPal transaction number, which is in the e-mail PayPal sent you after the payment."],
        },
        {
          title: "How the refund reaches you",
          list: [
            "We refund the full amount in dollars through PayPal, to the same payment method.",
            "The amount in dirhams on your statement may differ because of the exchange rate and your bank's fees; how long it takes depends on PayPal and your bank.",
            "After a full refund, the paid period is removed from your subscription.",
            "Payments made by hand, in cash or by transfer, are refunded the same way they were paid, in the same cases.",
          ],
        },
        { title: "Your other rights", p: ["This policy does not limit your rights with PayPal or under the law."] },
      ],
    },
  },
};

export const LEGAL: Record<SiteLang, LegalCopy> = { ar, fr, en };

export function legalMetadata(doc: LegalDocId, lang: SiteLang): Metadata {
  const d = LEGAL[lang].docs[doc];
  const name = lang === "ar" ? "طاهيرو تاجر" : "Tahiro POS";
  const languages: Record<string, string> = { "x-default": legalPath(doc, "ar") };
  for (const l of SITE_LANGS) languages[HREFLANG[l]] = legalPath(doc, l);
  return {
    title: { absolute: `${d.title} | ${name}` },
    description: d.description,
    alternates: { canonical: legalPath(doc, lang), languages },
    openGraph: { type: "website", url: legalPath(doc, lang), siteName: name, title: d.title, description: d.description },
    robots: { index: true, follow: true },
    formatDetection: { telephone: false, address: false, email: false },
  };
}
