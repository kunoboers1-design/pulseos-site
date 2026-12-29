// MARK: - Artikelen per app
// Comment NL: De statische lijst blijft ook zonder JavaScript volledig leesbaar.
(() => {
  const filter = document.querySelector('.app-filter');
  const select = filter.querySelector('select');
  const posts = [...document.querySelectorAll('#articles .story')];
  const more = document.querySelector('#articles .more-title');

  function showApp(app) {
    const visible = posts.filter(post => !app || post.dataset.app === app);
    for (const post of posts) {
      post.hidden = Boolean(app) && post.dataset.app !== app;
      post.classList.toggle('featured', post === visible[0]);
    }
    if (more) {
      more.hidden = visible.length < 2;
      visible[0].after(more);
    }
  }

  const url = new URL(location.href);
  const app = url.searchParams.get('app');
  select.value = posts.some(post => post.dataset.app === app) ? app : '';
  showApp(select.value);
  filter.hidden = false;
  select.addEventListener('change', () => {
    showApp(select.value);
    if (select.value) url.searchParams.set('app', select.value);
    else url.searchParams.delete('app');
    history.replaceState(history.state, '', url);
  });
})();
