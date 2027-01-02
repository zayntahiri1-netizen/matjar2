/**
 * The department a product most likely belongs to, from words in its name (Arabic, Darija, French,
 * English) — the on-device part of the auto-departments tool. Gemini can improve it when set up.
 */
import { looseKey, nameSimilarity } from "@/lib/ai/smartline";

type Guess = { name: string; emoji: string; color: string; words: string[] };

const G = (name: string, emoji: string, color: string, words: string): Guess => ({ name, emoji, color, words: words.split(" ").map(looseKey) });

export const DEPARTMENT_GUESSES: Guess[] = [
  G("ألبان وأجبان", "🥛", "#0ea5e9", "حليب لبن رايب جبن فرماج فروماج زبدة ياغورت يوغورت دانون جودة سنطرال lait yaourt fromage beurre milk cheese"),
  G("مشروبات", "🥤", "#ef4444", "مشروب عصير كوكا كولا فانطا سبرايت بيبسي ماء معدني سيدي علي سيدي حرازم اولماس jus soda eau coca pepsi fanta drink juice water"),
  G("زيوت", "🫒", "#84cc16", "زيت زيتون لوسيور عافية huile olive oil"),
  G("حبوب ودقيق", "🌾", "#d97706", "دقيق طحين فرينة سميدة سميد قمح شعير ارز روز عدس حمص فول لوبيا معكرونة شعرية كسكس farine riz semoule lentilles pates couscous flour rice pasta"),
  G("سكر وحلويات", "🍬", "#ec4899", "سكر قالب سنيدة حلوى شوكولاتة شكلاط بسكويت كيك كعك gaufrette sucre chocolat biscuit bonbon sugar candy"),
  G("قهوة وشاي", "☕", "#92400e", "قهوة قهوه كافي شاي اتاي اتاى café cafe the thé tea coffee"),
  G("تمور وفواكه جافة", "🌴", "#b45309", "تمر تمور شطبة مجهول بوفقوس لوز جوز كاوكاو زبيب تين dattes amandes noix raisins dates nuts"),
  G("خضر وفواكه", "🥕", "#16a34a", "طماطم مطيشة بطاطس بطاطا بصل جزر خيزو معدنوس قزبر نعناع تفاح موز برتقال ليمون tomates pommes oignons carottes banane orange vegetables fruit"),
  G("توابل", "🌶️", "#dc2626", "كمون ابزار فلفل ملح زعفران توابل كركم قرفة راس الحانوت epices sel poivre cumin spices"),
  G("منظفات", "🧴", "#6366f1", "صابون جافيل تيد اومو منظف مسحوق كلوركس فيم savon javel lessive detergent omo tide soap"),
  G("عناية شخصية", "🧼", "#a855f7", "شامبو معجون اسنان فرشاة مزيل حفاظات فوط shampoing dentifrice brosse couches deodorant shampoo"),
  G("معلبات", "🥫", "#f97316", "سردين طون تونة معلب مصبرات conserve thon sardine tuna"),
  G("خبز ومخبوزات", "🥖", "#ca8a04", "خبز كرواسون مسمن بغرير pain croissant bread"),
  G("لحوم ودواجن", "🍗", "#b91c1c", "لحم دجاج كفتة صوصيس viande poulet kefta saucisse meat chicken"),
  G("أدوات منزلية", "🍽️", "#64748b", "كاس صحن طنجرة ملعقة كيس اكياس سطل ممسحة verre assiette casserole cuillere sac"),
  G("إلكترونيات", "📱", "#0f172a", "هاتف تلفون شاحن سماعة بطارية سلك galaxy redmi iphone samsung xiaomi telephone chargeur ecouteurs phone charger"),
  G("مواد البناء", "🧱", "#78716c", "اسمنت سيمة حديد رمل ياجور جبص صباغة ciment fer sable brique peinture cement"),
  G("عطور وبخور", "🌸", "#db2777", "عطر بخور مسك عود عنبر parfum encens musc oud perfume"),
  G("ملابس", "👕", "#0891b2", "قميص سروال جوارب تقاشر حذاء صباط جلابة t-shirt pantalon chaussettes chaussures shirt socks shoes"),
];

/** The department name and look a product's name points to, or null. */
export function guessDepartment(productName: string): Guess | null {
  const words = looseKey(productName).split(" ");
  let best: Guess | null = null, score = 0;
  for (const g of DEPARTMENT_GUESSES) {
    let s = 0;
    for (const w of words) {
      if (w.length < 2) continue;
      for (const k of g.words) {
        if (!k) continue;
        if (w === k) s += 2;
        else if (w.length >= 3 && k.length >= 3 && (w.startsWith(k) || k.startsWith(w))) s += 1;
      }
    }
    if (s > score) { score = s; best = g; }
  }
  return score >= 1 ? best : null;
}

/** The shop's own department closest to a suggested name ("ألبان" → its "الألبان"), or null. */
export function matchDepartment<T extends { id: string; name: string }>(suggested: string, departments: T[]): T | null {
  let best: T | null = null, score = 0;
  for (const d of departments) {
    const s = nameSimilarity(suggested, d.name);
    if (s > score) { score = s; best = d; }
  }
  return score >= 0.7 ? best : null;
}
