import { type ComponentProps, type KeyboardEvent, useRef } from 'react'
import type { Look } from '../api'
import { useTexts } from '../i18n'
import { initials, PAIR_COLORS, PAIR_ICONS, PairShape, pairColor, pairIcon } from './PairLook'
import { Popover } from './Popover'

type Props = {
  /** Empty for a new pair without a name. */
  name: string
  look: Look
  onPick: (look: Look) => void
} & Pick<ComponentProps<typeof Popover>, 'anchor' | 'onClose'>

/** Chooses a pair's icon and color. A choice applies at once. */
export function PairPicker({ name, look, onPick, anchor, onClose }: Props) {
  const t = useTexts()
  const icon = pairIcon(look)
  const color = pairColor(look)
  // The last choice may not be saved yet, and the next one must not undo it. This also keeps an unknown icon or color.
  const latest = useRef<Look>({ icon: look.icon, color: look.color })
  const pick = (change: Look) => {
    latest.current = { ...latest.current, ...change }
    onPick(latest.current)
  }
  const usual = !icon && color === 'blue'
  /** Tab stops only at the chosen color and icon. The arrow keys reach the others. */
  const cell = (label: string, chosen: boolean) => ({
    type: 'button' as const,
    'aria-label': label,
    title: label,
    'aria-pressed': chosen,
    tabIndex: chosen ? 0 : -1,
  })
  return (
    <Popover
      label={name ? t.lookOf(name) : t.lookOfNew}
      anchor={anchor}
      align="left"
      first=".icons [aria-pressed='true']"
      onClose={onClose}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: The arrow keys move between the buttons inside. */}
      <div className="picker" onKeyDown={moveInGrid}>
        <div className="picker-head">
          <strong>{name || t.newPairTitle}</strong>
          <button
            type="button"
            className="reset"
            // It stays focusable, so the keyboard doesn't lose its place.
            aria-disabled={usual}
            onClick={() => usual || pick({ icon: null, color: null })}
          >
            {t.resetLook}
          </button>
        </div>
        <fieldset className="grid" aria-label={t.color}>
          {PAIR_COLORS.map((c) => (
            <button
              key={c}
              {...cell(t.pairColors[c], c === color)}
              className="cell swatch"
              data-color={c}
              onClick={() => pick({ color: c === 'blue' ? null : c })}
            >
              <i />
            </button>
          ))}
        </fieldset>
        <fieldset className="grid icons" aria-label={t.icon} data-color={color}>
          <button {...cell(t.initials, !icon)} className="cell" onClick={() => pick({ icon: null })}>
            <span className="initials">{initials(name) || 'AB'}</span>
          </button>
          {PAIR_ICONS.map((i) => (
            <button
              key={i}
              {...cell(t.pairIcons[i], i === icon)}
              className="cell"
              onClick={() => pick({ icon: i })}
            >
              <PairShape icon={i} />
            </button>
          ))}
        </fieldset>
      </div>
    </Popover>
  )
}

const STEPS: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 8, ArrowUp: -8 }

/** Both grids have eight columns, so the arrows also move from the colors to the icons. */
function moveInGrid(e: KeyboardEvent<HTMLElement>) {
  const step = STEPS[e.key]
  if (!step || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
  const cells = [...e.currentTarget.querySelectorAll<HTMLElement>('.cell')]
  const at = cells.indexOf(e.target as HTMLElement)
  if (at < 0) return
  e.preventDefault()
  e.stopPropagation()
  cells[at + step]?.focus()
}
