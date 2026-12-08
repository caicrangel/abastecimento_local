/**
 * Compressão no aparelho (RN-08): lado maior até 1600 px, JPEG ~0,7 (alvo 200–400 KB).
 * Usa <input capture> (funciona em HTTP), nunca getUserMedia.
 */
export async function comprimirFoto(arquivo: File, ladoMax = 1600, qualidade = 0.7): Promise<Blob> {
  let fonte: ImageBitmap | HTMLImageElement;
  try {
    fonte = await createImageBitmap(arquivo, { imageOrientation: 'from-image' });
  } catch {
    fonte = await new Promise<HTMLImageElement>((ok, falha) => {
      const img = new Image();
      const url = URL.createObjectURL(arquivo);
      img.onload = () => {
        URL.revokeObjectURL(url);
        ok(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        falha(new Error('Não foi possível ler a foto'));
      };
      img.src = url;
    });
  }
  const w = 'naturalWidth' in fonte ? fonte.naturalWidth : fonte.width;
  const h = 'naturalHeight' in fonte ? fonte.naturalHeight : fonte.height;
  const escala = Math.min(1, ladoMax / Math.max(w, h));
  const cw = Math.round(w * escala);
  const ch = Math.round(h * escala);
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) return arquivo;
  ctx.drawImage(fonte, 0, 0, cw, ch);
  if ('close' in fonte) fonte.close();
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', qualidade));
  return blob ?? arquivo;
}

/** Logo: até 600 px no lado maior, PNG (mantém o fundo transparente); grande demais, vira WebP. Devolve data URL. */
export async function prepararLogo(arquivo: File): Promise<string> {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = await new Promise<HTMLImageElement>((ok, falha) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => falha(new Error('Não foi possível ler a imagem. Use PNG, JPG ou WebP.'));
      i.src = url;
    });
    const escala = Math.min(1, 600 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * escala));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * escala));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Não foi possível ler a imagem.');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    let dados = canvas.toDataURL('image/png');
    if (dados.length > 750_000) dados = canvas.toDataURL('image/webp', 0.9);
    if (dados.length > 750_000) throw new Error('A imagem ficou grande demais. Use uma logo mais simples ou menor.');
    return dados;
  } finally {
    URL.revokeObjectURL(url);
  }
}
