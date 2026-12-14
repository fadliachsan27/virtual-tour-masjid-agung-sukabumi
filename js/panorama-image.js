export function isPanoramaImage(value) {
  return typeof value === 'string'
    && /^data:image\/(?:jpeg|jpg|png|webp|gif|avif|bmp);base64,[A-Za-z0-9+/]+=*$/i.test(value);
}
