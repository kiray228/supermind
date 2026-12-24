/** Картинка у темы карты: выбрать файл, вставить из буфера, бросить мышью — один путь, с понятной ошибкой. */
import { pickFile } from '../io/download';
import { shrink } from '../io/shrink';
import { toast } from '../store/appStore';
import { useDoc } from '../store/docStore';
import { findInSheet } from '../utils/tree';
import { t } from '../i18n/index';

export async function putImage(id: string, file: File): Promise<void> {
  try {
    const image = await shrink(file);
    const s = useDoc.getState();
    const sh = s.sheet();
    // пока картинка читалась, тему могли удалить
    if (sh && findInSheet(sh, id)) s.updateTopic(id, { image });
  } catch {
    toast(t('Эту картинку открыть не удалось. Подойдут JPG, PNG, WebP'));
  }
}

export async function pickImage(id: string): Promise<void> {
  const file = await pickFile('image/*');
  if (file) await putImage(id, file);
}
