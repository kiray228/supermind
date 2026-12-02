// Английский словарь целиком: грузится отдельным файлом и только при английском интерфейсе
import common from './common.ts';
import views from './views.ts';
import notes from './notes.ts';
import finance from './finance.ts';
import tasks from './tasks.ts';
import editor from './editor.ts';
import ui from './ui.ts';
import focus from './focus.ts';
import maps from './maps.ts';
import daily from './daily.ts';
import money from './money.ts';
import motion from './motion.ts';
import widgets from './widgets.ts';

const en: Record<string, string> = { ...common, ...views, ...notes, ...finance, ...tasks, ...editor, ...ui, ...focus, ...maps, ...daily, ...money, ...motion, ...widgets };
export default en;
