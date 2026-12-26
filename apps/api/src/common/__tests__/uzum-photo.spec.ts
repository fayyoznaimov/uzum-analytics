import { describe, expect, it } from 'vitest';
import { uzumPhoto } from '../uzum-photo';

describe('uzumPhoto', () => {
  it('добавляет размер к голому адресу SKU и меняет его у фото карточки', () => {
    expect(uzumPhoto('https://images.uzum.uz/abc123')).toBe('https://images.uzum.uz/abc123/t_product_240_low.jpg');
    expect(uzumPhoto('https://images.uzum.uz/abc123/t_product_80_low.jpg')).toBe('https://images.uzum.uz/abc123/t_product_240_low.jpg');
  });

  it('без фото или с чужим адресом — null', () => {
    expect(uzumPhoto(undefined)).toBeNull();
    expect(uzumPhoto('')).toBeNull();
    expect(uzumPhoto('https://example.com/abc123')).toBeNull();
  });
});
