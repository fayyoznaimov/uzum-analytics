/**
 * Фото Uzum приходят по-разному: у SKU — голый адрес без размера (`previewImage`, главное фото цвета),
 * у карточки — уже с размером. Здесь из любого получается маленькая картинка для таблиц.
 */
export function uzumPhoto(url: unknown, size = 't_product_240_low'): string | null {
  const id = /^https:\/\/images\.uzum\.uz\/([a-z0-9]+)(?:\/|$)/i.exec(String(url ?? ''))?.[1];
  return id ? `https://images.uzum.uz/${id}/${size}.jpg` : null;
}
