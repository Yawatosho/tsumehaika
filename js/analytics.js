let previousLocation = document.referrer;

export function trackPageView() {
  const heading = document.querySelector('#page-title')?.textContent;
  const pageTitle = heading === 'ツメハイカ' ? heading : `${heading}｜ツメハイカ`;
  window.gtag?.('event', 'page_view', {
    send_to: 'G-J6NS8CCNWN',
    page_title: pageTitle,
    page_location: location.href,
    page_referrer: previousLocation,
  });
  previousLocation = location.href;
}
