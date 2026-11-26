// Read both layouts before starting any animations, so each book travels from its actual position.
export function captureShelf(board) {
  const row = board.querySelector('.books');
  const baseline = row.getBoundingClientRect().bottom;
  return new Map([...row.children].map((node, index) => {
    const spine = node.firstElementChild;
    const bounds = node.getBoundingClientRect();
    return [Number(node.dataset.bookId), {
      node, spine, index, left: bounds.left,
      lift: spine.getBoundingClientRect().bottom - baseline,
    }];
  }));
}

export function playShelfMove(board, before, moved, history) {
  const after = captureShelf(board);
  const distance = Math.abs(after.get(moved[0]).index - before.get(moved[0]).index);
  const duration = distance <= 2 ? 250 : distance <= 5 ? 290 : 350;
  const slideStarts = 0.13;
  const liftedAt = 0.31;
  const landingStarts = 0.63;
  const alignedAt = 0.9;
  const styles = getComputedStyle(board);
  const easing = name => styles.getPropertyValue(`--ease-book-${name}`).trim();
  const liftEase = easing('lift');
  const slideEase = easing('slide');
  const landEase = easing('land');
  const outline = styles.getPropertyValue('--ink-blue').trim();
  const animations = [];
  const timing = { duration };

  for (const [id, end] of after) {
    const start = before.get(id);
    const dx = start.left - end.left;
    const dy = start.lift - end.lift;
    if (moved.includes(id)) {
      // Separate horizontal and vertical transforms so sliding can overlap lifting and landing.
      const raised = `translateY(${-15 - end.lift}px)`;
      animations.push(end.node.animate([
        { translate: `${dx}px`, transform: `translateY(${dy}px)`, zIndex: 4, easing: liftEase },
        { translate: `${dx}px`, offset: slideStarts, easing: slideEase },
        { transform: raised, offset: liftedAt },
        { transform: raised, offset: landingStarts, easing: landEase },
        { translate: '0px', offset: alignedAt },
        { translate: '0px', transform: 'translateY(0)', zIndex: 4 },
      ], timing));
      if (!history) {
        animations.push(end.spine.animate([
          { outlineColor: outline },
          { outlineColor: outline, offset: landingStarts },
          { outlineColor: 'transparent' },
        ], timing));
      }
    } else if (dx || dy) {
      animations.push(end.node.animate([
        { translate: `${dx}px`, transform: `translateY(${dy}px)`, easing: landEase },
        { translate: `${dx}px`, offset: slideStarts, easing: slideEase },
        { transform: 'translateY(0)', offset: 0.44 },
        { translate: '0px', offset: 0.84 },
        { translate: '0px', transform: 'translateY(0)' },
      ], timing));
    }
  }
  return animations;
}

export const VICTORY_MOTION = {
  lift: 11, rebound: 2, bookDuration: 400, bookStagger: 52,
  titleLead: 160, titleDuration: 180, detailsDelay: 105, detailsDuration: 160, revealLift: 4,
};

export function playShelfWave(board, delay) {
  const { lift, rebound, bookDuration, bookStagger } = VICTORY_MOTION;
  const styles = getComputedStyle(board);
  const rise = styles.getPropertyValue('--ease-book-lift').trim();
  const land = styles.getPropertyValue('--ease-book-land').trim();
  const settle = styles.getPropertyValue('--ease-settle').trim();
  return [...board.querySelectorAll('.book .spine')].map((spine, index) =>
    spine.animate([
      { transform: 'translateY(0)', easing: rise },
      { transform: `translateY(${-lift}px)`, offset: 0.36, easing: land },
      { transform: 'translateY(0)', offset: 0.69, easing: rise },
      { transform: `translateY(${-rebound}px)`, offset: 0.81, easing: settle },
      { transform: 'translateY(0)' },
    ], { duration: bookDuration, delay: delay + index * bookStagger }));
}

export function playResultReveal(nodes, duration) {
  return [...nodes].map(node => node.animate([
    { opacity: 0, transform: `translateY(${VICTORY_MOTION.revealLift}px)` },
    { opacity: 1, transform: 'translateY(0)' },
  ], { duration, easing: 'ease-out' }));
}
