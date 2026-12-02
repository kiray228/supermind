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
import kit from './kit.ts';
import kitDate from './kit-date.ts';
import kitCore from './kit-core.ts';
import kitDock from './kit-dock.ts';
import kitTime from './kit-time.ts';
import w3Detail from './w3-detail.ts';
import w3Quick from './w3-quick.ts';
import w3Cal from './w3-cal.ts';
import w3Rest from './w3-rest.ts';
import w3Finance from './w3-finance.ts';
import w3Hgf from './w3-hgf.ts';

const en: Record<string, string> = { ...common, ...views, ...notes, ...finance, ...tasks, ...editor, ...ui, ...focus, ...maps, ...daily, ...money, ...motion, ...widgets, ...kit, ...kitCore, ...kitDate, ...kitDock, ...kitTime, ...w3Detail, ...w3Quick, ...w3Cal, ...w3Rest, ...w3Finance, ...w3Hgf };
export default en;
