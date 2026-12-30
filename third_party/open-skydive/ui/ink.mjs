import { t } from './language.mjs'
const palette = {
  blue: '#235bff',
  red: '#ec3636',
  green: '#07894f',
  amber: '#ed8100',
  white: '#fff',
  black: '#19202d',
}
const svgNS = 'http://www.w3.org/2000/svg'
function item(tag, attributes) {
  const node = document.createElementNS(svgNS, tag)
  for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, v)
  return node
}

// Beside the thing the text is about: on the first side that is on screen and free, never on top of it.
// What is in `soon` is avoided too, unless nothing else is left.
export function besideSpot(subject, size, view, taken = [], soon = []) {
  const gap = 12, edge = 4
  const { x, y, width, height } = subject
  const middle = [x - size.width / 2, y - size.height / 2]
  const fit = ([left, top]) => [
    Math.max(edge, Math.min(left, view.width - size.width - edge)),
    Math.max(edge, Math.min(top, view.height - size.height - edge)),
  ]
  const overlaps = (left, top, b) =>
    left < b.x + b.width && left + size.width > b.x && top < b.y + b.height && top + size.height > b.y
  const own = { x: x - width / 2, y: y - height / 2, width, height }
  const spots = [
    [x + width / 2 + gap, middle[1]],
    [x - width / 2 - gap - size.width, middle[1]],
    [middle[0], y + height / 2 + gap],
    [middle[0], y - height / 2 - gap - size.height],
  ].map(fit)
  for (const avoid of [[own, ...taken, ...soon], [own, ...taken], [own]]) {
    const spot = spots.find((s) => !avoid.some((b) => overlaps(...s, b)))
    if (spot) return spot
  }
  return spots[0]
}

export function ink(layer, a, lifetime = 12000) {
  if (a.name === 'clear') return layer.replaceChildren()
  if (a.name === 'clearPreview') return layer.querySelectorAll('.preview').forEach((el) => el.remove())
  if (a.name === 'clearLive') return layer.querySelectorAll('.live').forEach((el) => el.remove())
  const color = palette[a.color] ?? palette.blue
  const box = document.createElement('div')
  box.className = 'annotation' + (a.preview ? ' preview' : '') + (a.live ? ' live' : '')
  const svg = item('svg', { viewBox: '0 0 1000 1000', preserveAspectRatio: 'none', fill: 'none' })
  const style = {
    stroke: color,
    'stroke-width': 3.5,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'vector-effect': 'non-scaling-stroke',
  }
  const { x, y, width: w, height: h } = a
  if (a.name === 'mark') {
    if (a.shape === 'box')
      svg.append(item('rect', { x: x - w / 2, y: y - h / 2, width: w, height: h, rx: 7, ...style }))
    else if (a.shape !== 'label')
      svg.append(item('ellipse', { cx: x, cy: y, rx: w / 2, ry: h / 2, ...style }))
  } else if (a.name === 'arrow') {
    const { x2, y2 } = a
    const theta = Math.atan2((y2 - y) * layer.clientHeight, (x2 - x) * layer.clientWidth)
    const head = (d) => [
      x2 - (14000 * Math.cos(theta + d)) / layer.clientWidth,
      y2 - (14000 * Math.sin(theta + d)) / layer.clientHeight,
    ]
    svg.append(
      item('polyline', { points: [[x, y], [x2, y2], head(0.48), [x2, y2], head(-0.48)].join(' '), ...style }),
    )
  } else if (a.name === 'draw') svg.append(item('polyline', { points: a.points.join(' '), ...style }))
  box.append(svg)
  if (a.label) {
    const label = document.createElement('span')
    label.textContent = a.literal ? a.label : t(a.label)
    const mid = x ?? a.points[0][0],
      top = y ?? a.points[0][1]
    label.style.background = color
    label.style.borderColor = color
    if (a.color === 'white') label.style.color = '#111'
    label.style.left = mid / 10 + '%'
    label.style.top = (a.shape === 'label' ? top : top - (h || 0) / 2) / 10 + '%'
    box.append(label)
  }
  // The native desktop overlay is click-through. Only the practice canvas
  // can receive close-button clicks without activating a window underneath.
  if (!a.preview && layer.hasAttribute('data-dismissible')) {
    const close = document.createElement('button')
    close.type = 'button'
    close.className = 'dismiss'
    close.title = close.ariaLabel = t('清除标注')
    close.textContent = '×'
    const corner =
      a.name === 'mark'
        ? [x - (w || 0) / 2, y - (h || 0) / 2]
        : a.name === 'arrow'
          ? [Math.min(x, a.x2), Math.min(y, a.y2)]
          : [Math.min(...a.points.map((p) => p[0])), Math.min(...a.points.map((p) => p[1]))]
    close.style.left = Math.max(2, Math.min(98, corner[0] / 10)) + '%'
    close.style.top = Math.max(3, Math.min(97, corner[1] / 10)) + '%'
    close.onclick = (e) => {
      e.stopPropagation()
      box.remove()
    }
    box.append(close)
  }
  // A withdrawn streaming preview must not evict a confirmed annotation.
  if (layer.children.length >= 32) {
    if (a.preview) return
    const oldest = layer.querySelector('.preview') || layer.firstElementChild
    oldest.remove()
  }
  layer.append(box)
  if (a.beside) {
    const label = box.querySelector('span')
    const view = { width: layer.clientWidth, height: layer.clientHeight }
    const px = (r) => ({
      x: (r.x / 1000) * view.width, y: (r.y / 1000) * view.height,
      width: (r.width / 1000) * view.width, height: (r.height / 1000) * view.height,
    })
    label.style.left = label.style.top = '0'
    const others = [...layer.querySelectorAll('.annotation span')].filter((el) => el !== label).map((el) => el.getBoundingClientRect())
    // The top middle belongs to the caption.
    const caption = { x: view.width / 2 - 180, y: 0, width: 360, height: 80 }
    const [left, top] = besideSpot(px(a), { width: label.offsetWidth, height: label.offsetHeight }, view,
      [caption, ...others, ...(a.avoid ? [px(a.avoid)] : [])],
      // The panel grows when it shows the answer.
      a.avoid ? [{ ...px(a.avoid), y: 0, height: view.height }] : [])
    label.style.left = left + 'px'
    label.style.top = top + 'px'
  } else if (a.label) {
    const label = box.querySelector('span')
    const left = label.offsetLeft - label.offsetWidth / 2
    label.style.left = Math.max(4, Math.min(left, layer.clientWidth - label.offsetWidth - 4)) + 'px'
    label.style.top =
      Math.max(
        4,
        Math.min(label.offsetTop - label.offsetHeight - 6, layer.clientHeight - label.offsetHeight - 4),
      ) + 'px'
  }
  if (!a.preview && !a.persistent) setTimeout(() => box.remove(), lifetime)
}
