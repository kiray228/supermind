/**
 * Языки интерфейса, добавленные к русскому, английскому, казахскому и испанскому (те же коды, что MORE в src/i18n/more.ts):
 * название по-русски — для инструкций ИИ, где «Ассистент» в меню приложения и готовый ответ на просьбу к ИИ в «Задать вопрос».
 */
export type MoreLang = 'zh' | 'ja' | 'ko' | 'de' | 'fr' | 'pt' | 'it' | 'tr' | 'ar' | 'hi' | 'id' | 'vi' | 'th' | 'pl' | 'uk' | 'nl';

interface Row {
  /** «язык …»: немецкий */
  name: string;
  /** «на … языке»: немецком */
  on: string;
  /** «Ассистент» в приложении */
  assistant: string;
  /** где он */
  where: string;
  /** готовый ответ: форму читают разработчики, с просьбой к ИИ — в «Ассистент» */
  reply: (where: string) => string;
}

export const MORE: Record<MoreLang, Row> = {
  zh: { name: 'китайский (упрощённый)', on: 'китайском (упрощённом)', assistant: '助手', where: '“更多”→“助手”（电脑上在左侧菜单的“助手”）', reply: (w) => `这个表单由 SuperMind 的开发者阅读，用来回答关于如何使用本应用的问题。想做规划、听建议、把目标拆成步骤或统计支出，请使用 AI 助手：打开${w}，把同样的内容发给它。` },
  ja: { name: 'японский', on: 'японском', assistant: 'アシスタント', where: '「その他」→「アシスタント」（パソコンでは左メニューの「アシスタント」）', reply: (w) => `このフォームは SuperMind の開発者が読み、アプリの使い方に関する質問にお答えするためのものです。計画づくりや相談、目標をステップに分けること、支出の集計は AI アシスタントにおまかせください。${w}を開いて、同じ内容を書いてください。` },
  ko: { name: 'корейский', on: 'корейском', assistant: '어시스턴트', where: '‘더보기’ → ‘어시스턴트’(컴퓨터에서는 왼쪽 메뉴의 ‘어시스턴트’)', reply: (w) => `이 양식은 SuperMind 개발자가 읽으며, 앱 사용 방법에 관한 질문에 답해 드리는 곳입니다. 계획 세우기, 조언, 목표를 단계로 나누기, 지출 계산은 AI 어시스턴트가 도와드립니다. ${w}를 열고 같은 내용을 적어 주세요.` },
  de: { name: 'немецкий', on: 'немецком', assistant: 'Assistent', where: '„Mehr“ → „Assistent“ (am Computer „Assistent“ im linken Menü)', reply: (w) => `Dieses Formular lesen die Entwickler von SuperMind, hier geht es um Fragen zur Bedienung der App. Beim Planen, für Tipps, um ein Ziel in Schritte zu zerlegen oder Ausgaben zusammenzurechnen, hilft dir der KI-Assistent: Öffne ${w} und schreib ihm dasselbe.` },
  fr: { name: 'французский', on: 'французском', assistant: 'Assistant', where: '« Plus » → « Assistant » (sur ordinateur, « Assistant » dans le menu de gauche)', reply: (w) => `Ce formulaire est lu par les développeurs de SuperMind : il sert aux questions sur l’utilisation de l’app. Pour planifier, demander un conseil, découper un objectif en étapes ou calculer vos dépenses, utilisez l’assistant IA : ouvrez ${w} et écrivez-lui la même chose.` },
  pt: { name: 'португальский (Бразилия)', on: 'португальском (бразильском)', assistant: 'Assistente', where: '“Mais” → “Assistente” (no computador, “Assistente” no menu à esquerda)', reply: (w) => `Este formulário é lido pelos desenvolvedores do SuperMind e serve para dúvidas sobre como usar o app. Para planejar, pedir conselhos, dividir uma meta em etapas ou somar seus gastos, use o assistente de IA: abra ${w} e escreva a mesma coisa.` },
  it: { name: 'итальянский', on: 'итальянском', assistant: 'Assistente', where: '«Altro» → «Assistente» (sul computer, «Assistente» nel menu a sinistra)', reply: (w) => `Questo modulo lo leggono gli sviluppatori di SuperMind e serve per le domande su come usare l’app. Per pianificare, chiedere consigli, dividere un obiettivo in passi o sommare le spese, usa l’assistente IA: apri ${w} e scrivigli la stessa cosa.` },
  tr: { name: 'турецкий', on: 'турецком', assistant: 'Asistan', where: '“Diğer” → “Asistan” (bilgisayarda soldaki menüde “Asistan”)', reply: (w) => `Bu formu SuperMind geliştiricileri okur; burası uygulamanın kullanımıyla ilgili sorular içindir. Plan yapmak, öneri almak, bir hedefi adımlara bölmek veya harcamalarını hesaplamak için yapay zekâ asistanını kullan: ${w} bölümünü aç ve aynı şeyi oraya yaz.` },
  ar: { name: 'арабский', on: 'арабском', assistant: 'المساعد', where: '«المزيد» ← «المساعد» (على الكمبيوتر: «المساعد» في القائمة الجانبية)', reply: (w) => `هذا النموذج يقرؤه مطوّرو SuperMind، وهو مخصص للأسئلة عن طريقة استخدام التطبيق. للتخطيط أو طلب نصيحة أو تقسيم هدف إلى خطوات أو حساب المصروفات استخدم المساعد الذكي: افتح ${w} واكتب له الكلام نفسه.` },
  hi: { name: 'хинди', on: 'хинди', assistant: 'असिस्टेंट', where: '“अन्य” → “असिस्टेंट” (कंप्यूटर पर बाईं ओर के मेन्यू में “असिस्टेंट”)', reply: (w) => `यह फ़ॉर्म SuperMind के डेवलपर पढ़ते हैं और यहाँ ऐप के इस्तेमाल से जुड़े सवालों के जवाब दिए जाते हैं। योजना बनाने, सलाह लेने, लक्ष्य को चरणों में बाँटने या ख़र्च जोड़ने के लिए AI असिस्टेंट का इस्तेमाल करें: ${w} खोलें और वही बात वहाँ लिखें।` },
  id: { name: 'индонезийский', on: 'индонезийском', assistant: 'Asisten', where: '“Lainnya” → “Asisten” (di komputer, “Asisten” di menu kiri)', reply: (w) => `Formulir ini dibaca oleh pengembang SuperMind dan dipakai untuk pertanyaan tentang cara menggunakan aplikasi. Untuk membuat rencana, meminta saran, membagi tujuan menjadi langkah, atau menghitung pengeluaran, gunakan asisten AI: buka ${w} dan tulis hal yang sama di sana.` },
  vi: { name: 'вьетнамский', on: 'вьетнамском', assistant: 'Trợ lý', where: '“Khác” → “Trợ lý” (trên máy tính: “Trợ lý” ở menu bên trái)', reply: (w) => `Biểu mẫu này do đội phát triển SuperMind đọc, dành cho câu hỏi về cách dùng ứng dụng. Để lên kế hoạch, xin lời khuyên, chia mục tiêu thành các bước hoặc tính chi tiêu, hãy dùng trợ lý AI: mở ${w} và viết lại đúng nội dung đó.` },
  th: { name: 'тайский', on: 'тайском', assistant: 'ผู้ช่วย', where: '“เพิ่มเติม” → “ผู้ช่วย” (บนคอมพิวเตอร์: “ผู้ช่วย” ในเมนูด้านซ้าย)', reply: (w) => `แบบฟอร์มนี้ทีมพัฒนา SuperMind เป็นผู้อ่าน ใช้สำหรับคำถามเกี่ยวกับวิธีใช้แอป หากต้องการวางแผน ขอคำแนะนำ แบ่งเป้าหมายเป็นขั้นตอน หรือสรุปค่าใช้จ่าย ให้ใช้ผู้ช่วย AI: เปิด ${w} แล้วพิมพ์ข้อความเดียวกันที่นั่น` },
  pl: { name: 'польский', on: 'польском', assistant: 'Asystent', where: '„Więcej” → „Asystent” (na komputerze „Asystent” w menu po lewej)', reply: (w) => `Ten formularz czytają twórcy SuperMind – służy do pytań o korzystanie z aplikacji. W planowaniu, poradach, dzieleniu celu na kroki czy podliczaniu wydatków pomoże asystent AI: otwórz ${w} i napisz mu to samo.` },
  uk: { name: 'украинский', on: 'украинском', assistant: 'Асистент', where: '«Ще» → «Асистент» (на комп’ютері — «Асистент» у меню ліворуч)', reply: (w) => `Цю форму читають розробники SuperMind — тут відповідають на запитання про те, як користуватися застосунком. Спланувати, порадити, розбити ціль на кроки чи порахувати витрати допоможе ШІ-асистент: відкрийте ${w} і напишіть йому те саме.` },
  nl: { name: 'нидерландский', on: 'нидерландском', assistant: 'Assistent', where: '‘Meer’ → ‘Assistent’ (op de computer: ‘Assistent’ in het menu links)', reply: (w) => `Dit formulier wordt gelezen door de makers van SuperMind en is bedoeld voor vragen over het gebruik van de app. Voor plannen, advies, een doel in stappen verdelen of je uitgaven optellen gebruik je de AI-assistent: open ${w} en schrijf daar hetzelfde.` },
};

export const MORE_LANGS = Object.keys(MORE) as MoreLang[];
export const isMoreLang = (v: unknown): v is MoreLang => typeof v === 'string' && Object.prototype.hasOwnProperty.call(MORE, v);
/** { код: значение } по всем новым языкам */
export const moreMap = <T>(f: (r: Row) => T): Record<MoreLang, T> => Object.fromEntries(MORE_LANGS.map((l) => [l, f(MORE[l])])) as Record<MoreLang, T>;
