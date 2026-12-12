import { Language } from '../types/trading';

const TRANSLATIONS: Record<Language, Record<string, string>> = {
  en: {
    brandTitle: 'Ahsan FX',
    brandSubtitle: 'Live Forex & Crypto Trading Terminal',
    navSettings: 'Settings',
    stopTradingToday: 'Stop Trading Today',
    stopTradingDesc: 'Daily loss limit or max trades reached. Wait for the next trading day.',
    strengthExplain:
      'Ahsan FX Strength (0–100) measures multi-timeframe technical indicator confluence — it is not a guaranteed win rate. Break-even at 85% payout is 54.1%.',
    bestPairTitle: 'Top Setup Right Now',
    settingsHeading: 'Ahsan FX Settings',
    otcNotice:
      'OTC Mode Note: Broker OTC quotes differ from live interbank/exchange prices. Ahsan FX analyzes real live market feeds for reference only.',
    footerDisclaimer:
      'Ahsan FX — Educational market analysis terminal. Binary options carry high financial risk; never trade funds you cannot afford to lose.',
  },
  ur: {
    brandTitle: 'Ahsan FX',
    brandSubtitle: 'لائیو فاریکس اور کرپٹو ٹریڈنگ ٹرمینل',
    navSettings: 'سیٹنگز',
    stopTradingToday: 'آج ٹریڈنگ بند کریں',
    stopTradingDesc: 'یومیہ نقصان یا ٹریڈز کی حد پوری ہو گئی ہے۔ اگلے دن کا انتظار کریں۔',
    strengthExplain:
      'Ahsan FX اسٹرینتھ (0–100) ٹیکنیکل انڈیکیٹرز کا اتفاق ظاہر کرتی ہے، یہ جیت کی گارنٹی نہیں ہے۔ 85% پے آؤٹ پر بریک ایون 54.1% ہے۔',
    bestPairTitle: 'اس وقت بہترین سیٹ اپ',
    settingsHeading: 'Ahsan FX سیٹنگز',
    otcNotice:
      'OTC نوٹ: بروکر کی OTC قیمتیں اصل لائیو مارکیٹ سے مختلف ہو سکتی ہیں۔ Ahsan FX اصل لائیو فیڈ کا تجزیہ دکھاتا ہے۔',
    footerDisclaimer:
      'Ahsan FX — تعلیمی مارکیٹ تجزیہ ٹرمینل۔ بائنری آپشنز میں زیادہ مالی خطرہ شامل ہے۔',
  },
};

export function t(lang: Language | string, key: string): string {
  const dict = lang === 'ur' ? TRANSLATIONS.ur : TRANSLATIONS.en;
  return dict[key] ?? TRANSLATIONS.en[key] ?? key;
}

export default { t };
