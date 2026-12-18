import { readdirSync, writeFileSync, readFileSync } from 'fs';

const IGNORED = new Set(['404.html', 'login.html', 'register.html', 'profile.html', 'pro-success.html', 'play.html']);
const ROOT = process.cwd();

const files = readdirSync(ROOT).filter(f => f.endsWith('.html') && !IGNORED.has(f));
let updated = 0;
for (const file of files) {
  try {
    const slug = file.replace('.html','');
    const meta = {
      title: 'StudyTools Blog — Guías Definitivas de Estudio 2026',
      description: 'Guías definitivas de estudio, consejos de expertos y herramientas de IA para estudiantes. Más de 35 guías gratuitas para estudiar mejor.'
    };
    const newHead = `<!doctype html>
<html lang="en">
<head>
<script src="/js/consent.js"></script>
<script async src="https://www.googletagmanager.com/gtag/js?id=G-66DETECVGK"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){window.dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', 'G-66DETECVGK');
</script>
<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','GTM-P8T9B392');</script>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>StudyTools Blog — Guías Definitivas de Estudio para 2026</title>
<meta name="description" content="StudyTools Blog: guías definitivas de estudio, consejos de expertos y herramientas de IA para estudiantes. Más de 35 guías gratuitas para estudiar mejor.">
<meta name="keywords" content="estudio, estudiar, IA, herramientas gratuitas, estudiantes, guías, técnicas, sin tarjeta">
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
<link rel="canonical" href="https://www.studytools.pro/blog.html">
<meta property="og:type" content="website">
<meta property="og:title" content="StudyTools Blog — Guías Definitivas de Estudio para 2026">
<meta property="og:description" content="StudyTools Blog: guías definitivas de estudio, consejos de expertos y herramientas de IA para estudiantes. Más de 35 guías gratuitas para estudiar mejor.">
<meta property="og:url" content="https://www.studytools.pro/blog.html">
<meta property="og:image" content="https://www.studytools.pro/images/index-og.png">
<meta property="og:site_name" content="StudyTools">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="StudyTools Blog — Guías Definitivas de Estudio para 2026">
<meta name="twitter:description" content="StudyTools Blog: guías definitivas de estudio, consejos de expertos y herramientas de IA para estudiantes.">
<meta name="twitter:image" content="https://www.studytools.pro/images/index-og.png">
<meta name="author" content="StudyTools Editorial Team">
<link rel="icon" href="/favicon.svg">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#2563eb">
<link rel="stylesheet" href="/css/studytools-design.css">
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "WebPage",
  "name": "StudyTools Blog — Guías Definitivas de Estudio para 2026",
  "url": "https://www.studytools.pro/blog.html",
  "description": "StudyTools Blog: guías definitivas de estudio, consejos de expertos y herramientas de IA para estudiantes. Más de 35 guías gratuitas.",
  "publisher": {
    "@type": "Organization",
    "name": "StudyTools",
    "logo": { "@type": "ImageObject", "url": "https://www.studytools.pro/favicon.svg" }
  },
  "datePublished": "2026-11-01",
  "dateModified": "2026-11-01"
}
</script>
</head>
<body>
<body>
`;
    const html = readFileSync(file, 'utf8');
    const start = html.indexOf('<!doctype html>');
    const end = html.indexOf('<body>');
    if (start >= 0 && end > start) {
      const newHtml = newHead + html.substring(end);
      writeFileSync(file, newHtml);
      updated++;
      console.log('Updated: ' + file);
    }
  } catch (e) {
    console.log('Error: ' + file + ' - ' + e.message);
  }
}
console.log('\nTotal updated: ' + updated);
