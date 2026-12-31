<script>
  import { setPlatform, translator, unitStore, viewStore } from '../src';

  let { platform, view, routes } = $props();
  setPlatform(platform, { routes });
  const count = viewStore(view);
  const settings = unitStore('state/settings');
  const t = translator();
</script>

<b>{$count}</b>
<p>{$settings ? $t('hi', { name: '<Ada>' }) : 'loading'}</p>
