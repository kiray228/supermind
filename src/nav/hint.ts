/** Какую подсказку об удержании показать: чистая функция, проверяется тестом */
export type HoldHintId = 'voice' | 'home';

/** Голос — первым: у раздела с «+» он только на удержании. В разделе со сферой голос и так на виду */
export const nextHint = (seen: readonly string[], action: boolean): HoldHintId | null => (action && !seen.includes('voice') ? 'voice' : seen.includes('home') ? null : 'home');
