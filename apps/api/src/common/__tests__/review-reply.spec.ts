import { describe, expect, it } from 'vitest';
import { addressName, EMPTY_REVIEW_REPLIES, emptyReviewReply, isEmptyReview, GIFT_OFFER, replyLanguage, replyRejectReason, hasGiftOffer, stripGiftOffer, withGiftOffer } from '../review-reply';

describe('ответы на отзывы', () => {
  it('язык: узбекский только по тексту отзыва, пустой отзыв — русский, имя не решает', () => {
    expect(replyLanguage({ content: '', customerName: 'Maqsudjon' })).toBe('ru');
    expect(replyLanguage({ content: null, pros: '  ', customerName: 'Aziza' })).toBe('ru');
    expect(replyLanguage({ content: 'полотенце понравилось, мягкое', customerName: 'Dilnoza' })).toBe('ru');
    expect(replyLanguage({ content: 'Juda yaxshi sochiq, rahmat' })).toBe('uz');
    expect(replyLanguage({ content: 'Сифати зўр, раҳмат' })).toBe('uz');
    expect(replyLanguage({ content: 'zor' })).toBe('uz'); // латиница без кириллицы
    expect(replyLanguage({ content: 'мне понравилось.' })).toBe('ru');
  });

  it('пустой отзыв — только пробелы и знаки', () => {
    expect(isEmptyReview({ content: '', pros: null, cons: undefined })).toBe(true);
    expect(isEmptyReview({ content: ' … ' })).toBe(true);
    expect(isEmptyReview({ content: 'ок' })).toBe(false);
  });

  it('обращение по имени: настоящее имя да, «Безымянный», «***», аноним — нет', () => {
    expect(addressName({ customerName: 'Наталья Р.' })).toBe('Наталья');
    expect(addressName({ customerName: 'maqsudjon' })).toBe('Maqsudjon');
    expect(addressName({ customerName: 'Безымянный' })).toBeNull();
    expect(addressName({ customerName: '***' })).toBeNull();
    expect(addressName({ customerName: 'Елена', anonymous: true })).toBeNull();
  });

  it('пустой отзыв: шаблон из банка, не повторяющий недавние, с именем впереди; банк исчерпан — самый давний', () => {
    const first = emptyReviewReply({ customerName: 'Наталья' }, []);
    expect(first).toBe('Наталья, спасибо за отзыв! Нам важно знать, что заказ вас порадовал 💚');
    const second = emptyReviewReply({ customerName: 'Безымянный' }, [first]);
    expect(second).toBe(EMPTY_REVIEW_REPLIES[1]);
    // Весь банк уже ушёл; recent — от новых к старым, значит самый давний шаблон — EMPTY_REVIEW_REPLIES[0].
    const recent = [...EMPTY_REVIEW_REPLIES].reverse().map((row, index) => (index % 2 ? `Имя, ${row[0].toLowerCase()}${row.slice(1)}` : row));
    expect(emptyReviewReply({}, recent)).toBe(EMPTY_REVIEW_REPLIES[0]);
    for (const row of EMPTY_REVIEW_REPLIES) expect(replyRejectReason(row, 'ru')).toBeNull();
  });

  it('проверка ответа модели: узбекские слова и буквы в русском, кириллица в узбекском, оценка, длина', () => {
    expect(replyRejectReason('Дамир, рахмат! Хурсандмиз, ёқди 💚', 'ru')).toBe('узбекские буквы в русском ответе');
    expect(replyRejectReason('Александр, рахмат! Havana ранглари понравились', 'ru')).toBe('узбекские слова в русском ответе');
    expect(replyRejectReason('Рахмат! Sauna sochiqni tanlaganingizdan xursandmiz', 'ru')).toBe('узбекские слова в русском ответе');
    expect(replyRejectReason('Спасибо, Елена! Пусть набор HAVANA служит долго 💚', 'ru')).toBeNull();
    expect(replyRejectReason('Спасибо за высокую оценку!', 'ru')).toBe('упоминает оценку');
    expect(replyRejectReason('Rahmat! Sochiq yoqqanidan xursandmiz 💚', 'uz')).toBeNull();
    expect(replyRejectReason('Рамат ака, раҳмат! Havana ранглари ёққани биз учун ҳам яхши янгилик 💚', 'uz')).toBe('кириллица в узбекском ответе');
    expect(replyRejectReason('Спасибо', 'ru')).toBe('слишком короткий');
  });
});

describe('подарок на следующую покупку в ответе на отзыв (владелец 07.12.2026)', () => {
  it('4–5★: в конце благодарность и подарок, у шаблона — только подарок, 1–3★ без изменений', () => {
    expect(withGiftOffer('Рады, что полотенца понравились 💚', 'ru', 5)).toBe(`Рады, что полотенца понравились 💚 ${GIFT_OFFER.ru.thanks} ${GIFT_OFFER.ru.gift}`);
    expect(withGiftOffer('Спасибо за отзыв! 💚', 'ru', 4, { thanks: false })).toBe(`Спасибо за отзыв! 💚 ${GIFT_OFFER.ru.gift}`);
    expect(withGiftOffer('Xursandmiz 💚', 'uz', 5)).toContain("kichik sovg'a");
    expect(withGiftOffer('Извините за неудобство.', 'ru', 3)).toBe('Извините за неудобство.');
  });

  it('хвост не дублируется и снимается для стоп-листа повторов', () => {
    const once = withGiftOffer('Рады, что понравилось 💚', 'ru', 5);
    expect(withGiftOffer(once, 'ru', 5)).toBe(once);
    expect(stripGiftOffer(once)).toBe('Рады, что понравилось 💚');
    expect(stripGiftOffer(withGiftOffer('Спасибо за отзыв! 💚', 'ru', 5, { thanks: false }))).toBe('Спасибо за отзыв! 💚');
  });
});

describe('подарок своими словами модели', () => {
  it('узнаёт предложение подарка в любой формулировке, без него — запасная фраза', () => {
    expect(hasGiftOffer('Очень рады! А к следующему заказу у нас для вас маленький подарок — просто напишите нам в личку.', 'ru')).toBe(true);
    expect(hasGiftOffer("Rahmat! Keyingi xaridingizga sovg'a bor — bizga shaxsiy xabar yozing.", 'uz')).toBe(true);
    expect(hasGiftOffer('Рады, что понравилось 💚', 'ru')).toBe(false);
    expect(hasGiftOffer(withGiftOffer('Рады, что понравилось 💚', 'ru', 5), 'ru')).toBe(true);
    expect(replyRejectReason('Очень рады! '.repeat(50), 'ru')).toBe('длиннее 500 символов');
  });
});
