import { readFileSync, readdirSync } from 'node:fs';

// Filtrar solo páginas de contenido (excluir técnicos, login, etc.)
const ignored = ['404.html', 'login.html', 'register.html', 'profile.html', 'pro-success.html', 'play.html'];
const files = readdirSync('.').filter(f => f.endsWith('.html') && !ignored.includes(f));

const results = [];

for (const f of files) {
  try {
    const html = readFileSync(f, 'utf8');
    // Extraer title
    const titleMatch = html.match(/<title[^>]*>([\\s\\S]*?)<\\/title>/i);
    const title = titleMatch ? titleMatch[1].trim() : '';
    // Extraer meta description
    const descMatch = html.match(/<meta[^>]*name=[\"']description[\"'][^>]*content=[\"']([^"']*)["']/i) || 
                      html.match(/<meta[^>]*property=[\"']og:description[\"'][^>]*content=[\"']([^"']*)["']/i) ||
                      html.match(/<meta[^>]*content=[\"']([^"']*)[\"'][^>]*name=[\"']og:description[\"']/i);
    const description = descMatch ? descMatch[1].trim() : '';
    results.push({ file: f, title, description });
  } catch (e) {
    results.push({ file: f, title: 'ERROR', description: 'ERROR' });
  }
}

// Sort by title length (shortest first = likely thinnest content)
results.sort((a, b) => a.title.length - b.title.length);

// Output CSV
const header = 'file,title_length,title,description_length,description\n';
const rows = results.map(r => `${r.file},${r.title.length},"${r.title.replace(',', '\\,')}",${r.description.length},"${r.description.replace(',', '\\,')}"`).join('\n');
console.log(header + rows);

// Also print summary of thin content (title < 30 chars)
const thin = results.filter(r => r.title.length > 0 && r.title.length < 30);
console.log(`\\n=== PÁGINAS DELGADAS (title < 30 chars): ${thin.length} ===`);
thin.forEach(r => console.log(`${r.file}: title=${r.title.length} chars - "${r.title}"`));

// Print summary of very thin (title < 10 chars)
const veryThin = results.filter(r => r.title.length > 0 && r.title.length < 10);
console.log(`\\n=== PÁGINAS MUY DELGADAS (title < 10 chars): ${veryThin.length} ===`);
veryThin.forEach(r => console.log(`${r.file}: title=${r.title.length} chars - "${r.title}"`));