import { btn, icon, type Icon } from '../ui'
import { pieces, type Piece, type PieceId, type Placement } from './pieces'

export const icons: Record<PieceId, Icon> = {
  left: 'CornerUpLeft',
  straight: 'ArrowUp',
  right: 'CornerUpRight',
  climb: 'TrendingUp',
  descent: 'TrendingDown',
  jump: 'Rainbow',
  loop: 'RotateCcw',
  splitLeft: 'Split',
  splitRight: 'Split',
}
const groups: [string, PieceId[]][] = [
  ['palette', ['left', 'straight', 'right']],
  ['palette splits', ['splitLeft', 'splitRight']],
  ['palette stunts', ['climb', 'descent', 'jump', 'loop']],
]

export const emptyPanel = `<h3>Pieces</h3>
  <p>Begin with a start straight, then add pieces to its end.</p>
  ${btn('starter', 'New starter', 'Plus', 'btn primary')}`

export const isPiece = (id: string): id is PieceId => Object.hasOwn(pieces, id)

function guidance(ready: boolean, placement?: Placement) {
  if (!placement)
    return `<p>${
      ready
        ? 'The circuit is ready. Test drive it, or reshape it in Move.'
        : 'Choose a piece to preview it at the end of the road.'
    }</p>`
  if (placement.problem) return `<p class="bad" role="alert">${placement.problem}</p>`
  return `<p>${
    placement.closes
      ? 'This piece closes the circuit at node 1.'
      : `Joins at node ${placement.from + 1}. The ${placement.ready ? 'green strip returns' : 'pale strip is the unfinished return'} to node 1.`
  }</p>`
}

function detail(piece: PieceId, { track, to }: Placement) {
  const { note, exit }: Piece = pieces[piece]
  if (!note) return ''
  const height = exit.h ? ` Ends at ${Math.round(track.points[to].h)} m elevation.` : ''
  return `<p>${note}${height}</p>`
}

function controls({ problem }: Placement) {
  return `<div class="flex">
    <button class="btn primary" data-action="commit" ${problem ? 'disabled' : ''}>${icon('Check')}Place piece</button>
    ${btn('cancel', 'Cancel', 'X')}</div>`
}

export function piecePanel(ready: boolean, piece?: PieceId, placement?: Placement) {
  return `<h3>Pieces</h3>
    <div class="palettes">${groups
      .map(
        ([style, ids]) =>
          `<div class="${style}">${ids
            .map((id) =>
              btn('piece-' + id, pieces[id].label, icons[id], 'btn ' + (id === piece ? 'active' : ''))
            )
            .join('')}</div>`
      )
      .join('')}</div>
    ${guidance(ready, placement)}
    ${piece && placement && !placement.problem ? detail(piece, placement) : ''}
    ${placement ? controls(placement) : ''}
    <hr>${btn('starter', 'New starter', 'Plus')}`
}
