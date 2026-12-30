// Telegram botunun komutları ve /menu listesi. Telegram'ın "/" menüsü de kurulumda buradan yazılır (deploy-bot.yml).

export const KOMUTLAR = [
  { command: "menu", description: "Neler yapabilirim: bütün işlevler" },
  { command: "gostergeler", description: "Etkileşimli göstergeler ve grafikler" },
  { command: "iddia", description: "Haber metnini resmî veriyle karşılaştır" },
  { command: "toplanti", description: "Toplantıya hazırlan: konu yaz" },
  { command: "brifing", description: "Sabah brifingi: saat ve içerik" },
  { command: "yeni", description: "Sohbeti sıfırla" },
];

// Listenin altındaki düğmeler: dokununca soru sorulmuş gibi yanıtlanır
export const ORNEKLER = [
  ["Son TÜİK bülteni", "Son açıklanan TÜİK bülteninde ne var?"],
  ["Enflasyon", "Son 6 ayda yıllık TÜFE nasıl seyretti?"],
  ["Dolar/TL", "Dolar kuru bu ay ne kadar değişti?"],
  ["TCMB rezervleri", "TCMB rezervleri son 4 haftada nasıl değişti?"],
  ["Son PPK metni", "Son PPK kararında ne dendi, önceki metne göre ne değişti?"],
  ["Sıradaki toplantılar", "TCMB, Fed ve ECB’nin sıradaki faiz toplantıları ne zaman?"],
  ["Yıl sonu senaryosu", "Aylık enflasyon %1,5 gelirse yıl sonunda yıllık enflasyon ne olur?"],
  ["Kur ve enflasyon", "Dolar kurundaki değişim TÜFE’ye kaç ay gecikmeyle yansıyor?"],
];

export const menuMu = (t) => /^(\/(start|yard[ıi]m|men[uü]|komutlar)|men[uü]|komutlar|yard[ıi]m|neler yapabilirsin\??)$/i.test(String(t || "").trim().replace(/İ/g, "i"));

export function menuMesaji(origin, yoneticiMi = false) {
  const text = `Merhaba! Veri Merkezi’nde yapabileceklerin:

<b>Soru sor</b> (komut gerekmez, yazman yeterli)
• <b>Veri:</b> enflasyon, kur, faiz, rezerv, büyüme, işsizlik, ABD ve Euro Bölgesi. Uygun yanıtlara grafik eklenir.
• <b>TÜİK bültenleri:</b> son açıklananlar ve temel rakamlar
• <b>Faiz kararları:</b> TCMB, Fed ve ECB metinleri, değişen ifadeler, toplantı tarihleri
• <b>Hesap:</b> reel faiz, bileşik ve yıllık değişim, ortalama
• <b>Senaryo:</b> aylık enflasyon varsayımından yıllık oran
• <b>İlişki:</b> iki gösterge arasında korelasyon, gecikme, eğilim ve mevsimsellik

<b>Komutlar</b>
/gostergeler – etkileşimli grafikler
/iddia – haber metnindeki rakamları resmî veriyle karşılaştırır. Ekran görüntüsünü komutsuz da gönderebilirsin.
/toplanti – yazdığın konuda toplantı notu hazırlar, ör. <code>/toplanti konut ve kredi</code>
/brifing – sabah brifinginin saati, günleri ve içeriği, ör. <code>/brifing 08:30</code>
/yeni – sohbeti sıfırlar; önceki sorular bağlamdan çıkar
/menu – bu liste${yoneticiMi ? "\n/kullanicilar – erişimi olanlar, açma ve kapatma (yalnızca sen)" : ""}

<b>Kendiliğinden gelenler</b>
• Seçtiğin saatte sabah brifingi
• PPK kararı ile TCMB, Fed ve ECB karar metinlerinin özeti

Denemek için bir düğmeye dokun:`;
  const d = ORNEKLER.map(([ad], i) => ({ text: ad, callback_data: `s:${i}` })), satir = [];
  for (let i = 0; i < d.length; i += 2) satir.push(d.slice(i, i + 2));
  if (origin) satir.push([{ text: "📈 Göstergeleri aç", web_app: { url: `${origin}/mini` } }]);
  return { text, parse_mode: "HTML", link_preview_options: { is_disabled: true }, reply_markup: { inline_keyboard: satir } };
}
