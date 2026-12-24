import type { Declaration, Plugin, Rule } from 'postcss'

/**
 * Письмо справа налево (арабский, <html dir="rtl">). Стили в проекте пишутся обычными «left / right», а сборка переводит стороны
 * в логические: left → inset-inline-start, margin-right → margin-inline-end и т. д. При dir="ltr" это ровно то же самое,
 * при dir="rtl" экран зеркалится сам. Не переводятся: правила с «left: 50%» (центр одинаков в обе стороны), кадры @keyframes
 * и всё внутри элементов с dir="ltr" (карта, Гант, графики) — там начало строки и так слева. Скругления остаются как есть,
 * а зеркальный вариант пишется отдельным правилом [dir='rtl']: логические углы понимает только Chrome 89+, а у нас с 87 —
 * сборка заменила бы их на :not(:lang(…)), и приоритет правил поменялся бы у всех языков. Угол задаём короткой записью border-radius.
 */
const SIDES: Record<string, string> = {
  left: 'inset-inline-start',
  right: 'inset-inline-end',
  'margin-left': 'margin-inline-start',
  'margin-right': 'margin-inline-end',
  'padding-left': 'padding-inline-start',
  'padding-right': 'padding-inline-end',
  'scroll-margin-left': 'scroll-margin-inline-start',
  'scroll-margin-right': 'scroll-margin-inline-end',
  'scroll-padding-left': 'scroll-padding-inline-start',
  'scroll-padding-right': 'scroll-padding-inline-end',
}
for (const p of ['', '-width', '-style', '-color']) {
  SIDES[`border-left${p}`] = `border-inline-start${p}`
  SIDES[`border-right${p}`] = `border-inline-end${p}`
}

/** «0 calc(1px + 2px) 0 4px» → части по пробелам, скобки не рвутся */
export function parts(value: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of value.trim()) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (/\s/.test(ch) && depth === 0) {
      if (cur) out.push(cur)
      cur = ''
    } else cur += ch
  }
  if (cur) out.push(cur)
  return out
}

/** Свойство и значение → то же логическими сторонами; null — менять нечего */
export function logical(prop: string, value: string): [string, string][] | null {
  if (prop === 'left' || prop === 'right') return [[SIDES[prop], value]]
  if (SIDES[prop]) return [[SIDES[prop], value]]
  if (prop === 'text-align') return value === 'left' ? [[prop, 'start']] : value === 'right' ? [[prop, 'end']] : null
  const v = parts(value)
  if (v.length === 4 && v[1] !== v[3] && /^(margin|padding|inset|scroll-margin|scroll-padding)$/.test(prop)) {
    const p = (s: string) => (prop === 'inset' ? (/^(top|bottom)$/.test(s) ? s : `inset-${s}`) : `${prop}-${s}`)
    return [[p('top'), v[0]], [p('inline-end'), v[1]], [p('bottom'), v[2]], [p('inline-start'), v[3]]]
  }
  return null
}

/** Скругления «верх-лево верх-право низ-право низ-лево» → для rtl; null — лево и право одинаковы */
export function mirrorRadius(value: string): string | null {
  const v = parts(value)
  if (v.length < 2 || value.includes('/')) return null
  const [tl, tr, br, bl] = [v[0], v[1], v[2] ?? v[0], v[3] ?? v[1]]
  return tl === tr && br === bl ? null : `${tr} ${tl} ${bl} ${br}`
}

/** Толщина рамки «верх право низ лево» → для rtl; null — лево и право одинаковы */
export function mirrorWidth(value: string): string | null {
  const v = parts(value)
  return v.length === 4 && v[1] !== v[3] ? `${v[0]} ${v[3]} ${v[2]} ${v[1]}` : null
}

/** Сдвиг по горизонтали в пикселях (ручка переключателя, въезд панели) — для rtl в другую сторону */
export function mirrorShift(value: string): string | null {
  let hit = false
  const flip = (x: string) => {
    if (/^0(px)?$/.test(x)) return x
    hit = true
    return x.startsWith('-') ? x.slice(1) : /^[\d.]/.test(x) ? `-${x}` : `calc(-1 * ${x})`
  }
  const out = value.replace(/translate(X|3d)?\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g, (_m, kind: string | undefined, args: string) => {
    const a = args.split(/,(?![^(]*\))/).map((s) => s.trim())
    a[0] = flip(a[0])
    return `translate${kind ?? ''}(${a.join(', ')})`
  })
  return hit ? out : null
}

const inKeyframes = (d: Declaration) => {
  const at = d.parent?.parent
  return !!at && at.type === 'atrule' && /keyframes$/.test((at as { name?: string }).name ?? '')
}

/** «left: 50%» и отступ или сдвиг на половину ширины: одинаково в обе стороны, правило целиком остаётся как есть */
const centred = (r: Rule) => r.nodes.some((n) => n.type === 'decl' && (n.prop === 'left' || n.prop === 'right') && n.value.trim() === '50%')

export function rtl(): Plugin {
  return {
    postcssPlugin: 'supermind-rtl',
    OnceExit(root, { Declaration: Decl }) {
      const moved: { rule: Rule; prop: string; value: string; important: boolean }[] = []
      root.walkDecls((d) => {
        if (inKeyframes(d) || d.parent?.type !== 'rule') return
        const rule = d.parent as Rule
        if (/\[dir=/.test(rule.selector) || centred(rule)) return
        if (d.prop === 'transform') {
          // проценты без «left: 50%»: место задаёт скрипт в пикселях слева — не трогаем
          const m = /translate[^(]*\(\s*-?\d+%/.test(d.value) ? null : mirrorShift(d.value)
          if (m) moved.push({ rule, prop: d.prop, value: m, important: d.important })
          return
        }
        if (d.prop === 'border-radius' || d.prop === 'border-width') {
          const m = d.prop === 'border-radius' ? mirrorRadius(d.value) : mirrorWidth(d.value)
          if (m) moved.push({ rule, prop: d.prop, value: m, important: d.important })
          return
        }
        const to = logical(d.prop, d.value)
        if (to) d.replaceWith(...to.map(([prop, value]) => new Decl({ prop, value, important: d.important })))
      })
      for (const { rule, prop, value, important } of moved) {
        const c = rule.clone({ nodes: [], selectors: rule.selectors.map((s) => (/^(:root|html)\b/.test(s) ? `${s}[dir='rtl']` : `[dir='rtl'] ${s}`)) })
        c.append(new Decl({ prop, value, important }))
        rule.after(c)
      }
    },
  }
}
