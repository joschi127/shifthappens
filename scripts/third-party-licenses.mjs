// Erzeugt die Liste der mitgelieferten Fremdbibliotheken mit Lizenztexten (ADR 0015).
// Beim Build werden genau die Pakete erfasst, die im Bundle landen, plus die Laufzeit des
// generierten Service Workers. Ergebnis: licenses.json im Build.
import fs from 'node:fs';
import path from 'node:path';

const OUTPUT_FILE = 'licenses.json';

// Ausgelieferte Pakete, die nicht über den Modulgraphen des App-Bundles erfasst werden
const EXTRA_PACKAGES = [
  // Laufzeit des generierten Service Workers (vite-plugin-pwa / Workbox)
  'workbox-core',
  'workbox-expiration',
  'workbox-precaching',
  'workbox-routing',
  'workbox-strategies',
  'workbox-window'
];

const MIT_TEXT = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.`;

const BSD_3_TEXT = `Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its contributors
   may be used to endorse or promote products derived from this software
   without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`;

const APACHE_2_TEXT = `Apache License
Version 2.0, January 2004
http://www.apache.org/licenses/

TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

1. Definitions.

   "License" shall mean the terms and conditions for use, reproduction,
   and distribution as defined by Sections 1 through 9 of this document.

   "Licensor" shall mean the copyright owner or entity authorized by
   the copyright owner that is granting the License.

   "Legal Entity" shall mean the union of the acting entity and all
   other entities that control, are controlled by, or are under common
   control with that entity. For the purposes of this definition,
   "control" means (i) the power, direct or indirect, to cause the
   direction or management of such entity, whether by contract or
   otherwise, or (ii) ownership of fifty percent (50%) or more of the
   outstanding shares, or (iii) beneficial ownership of such entity.

   "You" (or "Your") shall mean an individual or Legal Entity
   exercising permissions granted by this License.

   "Source" form shall mean the preferred form for making modifications,
   including but not limited to software source code, documentation
   source, and configuration files.

   "Object" form shall mean any form resulting from mechanical
   transformation or translation of a Source form, including but
   not limited to compiled object code, generated documentation,
   and conversions to other media types.

   "Work" shall mean the work of authorship, whether in Source or
   Object form, made available under the License, as indicated by a
   copyright notice that is included in or attached to the work
   (an example is provided in the Appendix below).

   "Derivative Works" shall mean any work, whether in Source or Object
   form, that is based on (or derived from) the Work and for which the
   editorial revisions, annotations, elaborations, or other modifications
   represent, as a whole, an original work of authorship. For the purposes
   of this License, Derivative Works shall not include works that remain
   separable from, or merely link (or bind by name) to the interfaces of,
   the Work and Derivative Works thereof.

   "Contribution" shall mean any work of authorship, including
   the original version of the Work and any modifications or additions
   to that Work or Derivative Works thereof, that is intentionally
   submitted to Licensor for inclusion in the Work by the copyright owner
   or by an individual or Legal Entity authorized to submit on behalf of
   the copyright owner. For the purposes of this definition, "submitted"
   means any form of electronic, verbal, or written communication sent
   to the Licensor or its representatives, including but not limited to
   communication on electronic mailing lists, source code control systems,
   and issue tracking systems that are managed by, or on behalf of, the
   Licensor for the purpose of discussing and improving the Work, but
   excluding communication that is conspicuously marked or otherwise
   designated in writing by the copyright owner as "Not a Contribution."

   "Contributor" shall mean Licensor and any individual or Legal Entity
   on behalf of whom a Contribution has been received by Licensor and
   subsequently incorporated within the Work.

2. Grant of Copyright License. Subject to the terms and conditions of
   this License, each Contributor hereby grants to You a perpetual,
   worldwide, non-exclusive, no-charge, royalty-free, irrevocable
   copyright license to reproduce, prepare Derivative Works of,
   publicly display, publicly perform, sublicense, and distribute the
   Work and such Derivative Works in Source or Object form.

3. Grant of Patent License. Subject to the terms and conditions of
   this License, each Contributor hereby grants to You a perpetual,
   worldwide, non-exclusive, no-charge, royalty-free, irrevocable
   (except as stated in this section) patent license to make, have made,
   use, offer to sell, sell, import, and otherwise transfer the Work,
   where such license applies only to those patent claims licensable
   by such Contributor that are necessarily infringed by their
   Contribution(s) alone or by combination of their Contribution(s)
   with the Work to which such Contribution(s) was submitted. If You
   institute patent litigation against any entity (including a
   cross-claim or counterclaim in a lawsuit) alleging that the Work
   or a Contribution incorporated within the Work constitutes direct
   or contributory patent infringement, then any patent licenses
   granted to You under this License for that Work shall terminate
   as of the date such litigation is filed.

4. Redistribution. You may reproduce and distribute copies of the
   Work or Derivative Works thereof in any medium, with or without
   modifications, and in Source or Object form, provided that You
   meet the following conditions:

   (a) You must give any other recipients of the Work or
       Derivative Works a copy of this License; and

   (b) You must cause any modified files to carry prominent notices
       stating that You changed the files; and

   (c) You must retain, in the Source form of any Derivative Works
       that You distribute, all copyright, patent, trademark, and
       attribution notices from the Source form of the Work,
       excluding those notices that do not pertain to any part of
       the Derivative Works; and

   (d) If the Work includes a "NOTICE" text file as part of its
       distribution, then any Derivative Works that You distribute must
       include a readable copy of the attribution notices contained
       within such NOTICE file, excluding those notices that do not
       pertain to any part of the Derivative Works, in at least one
       of the following places: within a NOTICE text file distributed
       as part of the Derivative Works; within the Source form or
       documentation, if provided along with the Derivative Works; or,
       within a display generated by the Derivative Works, if and
       wherever such third-party notices normally appear. The contents
       of the NOTICE file are for informational purposes only and
       do not modify the License. You may add Your own attribution
       notices within Derivative Works that You distribute, alongside
       or as an addendum to the NOTICE text from the Work, provided
       that such additional attribution notices cannot be construed
       as modifying the License.

   You may add Your own copyright statement to Your modifications and
   may provide additional or different license terms and conditions
   for use, reproduction, or distribution of Your modifications, or
   for any such Derivative Works as a whole, provided Your use,
   reproduction, and distribution of the Work otherwise complies with
   the conditions stated in this License.

5. Submission of Contributions. Unless You explicitly state otherwise,
   any Contribution intentionally submitted for inclusion in the Work
   by You to the Licensor shall be under the terms and conditions of
   this License, without any additional terms or conditions.
   Notwithstanding the above, nothing herein shall supersede or modify
   the terms of any separate license agreement you may have executed
   with Licensor regarding such Contributions.

6. Trademarks. This License does not grant permission to use the trade
   names, trademarks, service marks, or product names of the Licensor,
   except as required for reasonable and customary use in describing the
   origin of the Work and reproducing the content of the NOTICE file.

7. Disclaimer of Warranty. Unless required by applicable law or
   agreed to in writing, Licensor provides the Work (and each
   Contributor provides its Contributions) on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
   implied, including, without limitation, any warranties or conditions
   of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
   PARTICULAR PURPOSE. You are solely responsible for determining the
   appropriateness of using or redistributing the Work and assume any
   risks associated with Your exercise of permissions under this License.

8. Limitation of Liability. In no event and under no legal theory,
   whether in tort (including negligence), contract, or otherwise,
   unless required by applicable law (such as deliberate and grossly
   negligent acts) or agreed to in writing, shall any Contributor be
   liable to You for damages, including any direct, indirect, special,
   incidental, or consequential damages of any character arising as a
   result of this License or out of the use or inability to use the
   Work (including but not limited to damages for loss of goodwill,
   work stoppage, computer failure or malfunction, or any and all
   other commercial damages or losses), even if such Contributor
   has been advised of the possibility of such damages.

9. Accepting Warranty or Additional Liability. While redistributing
   the Work or Derivative Works thereof, You may choose to offer,
   and charge a fee for, acceptance of support, warranty, indemnity,
   or other liability obligations and/or rights consistent with this
   License. However, in accepting such obligations, You may act only
   on Your own behalf and on Your sole responsibility, not on behalf
   of any other Contributor, and only if You agree to indemnify,
   defend, and hold each Contributor harmless for any liability
   incurred by, or claims asserted against, such Contributor by reason
   of your accepting any such warranty or additional liability.

END OF TERMS AND CONDITIONS`;

// Standardtexte für Pakete, denen kein Lizenztext beiliegt
const STANDARD_TEXTS = { MIT: MIT_TEXT, 'BSD-3-Clause': BSD_3_TEXT, 'Apache-2.0': APACHE_2_TEXT };

// Ergänzende Hinweise zu einzelnen Paketen
const NOTES = {};

// Inhalte ohne eigenes (installiertes) npm-Paket mit passender Lizenz
const EXTRA_ENTRIES = [];

const LICENSE_FILE = /^(licen[cs]e|copying|notice)(\.(md|txt|mit))?$/i;
const LICENSE_FILE_PREFIX = /^(licen[cs]e|copying|notice)[-.]/i;

/** Paketname zu einer Modul-ID (Pfad innerhalb von node_modules), sonst null */
export function packageFromModuleId(id) {
  const normalized = id.replace(/\\/g, '/').replace(/^\0/, '').split('?')[0];
  const index = normalized.lastIndexOf('/node_modules/');
  if (index < 0) return null;
  const parts = normalized.slice(index + '/node_modules/'.length).split('/');
  const name = parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0];
  return { name, dir: normalized.slice(0, index + '/node_modules/'.length) + name };
}

const repositoryUrl = (pkg) => {
  const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
  if (!repo) return pkg.homepage;
  if (/^github:/.test(repo) || /^[\w-]+\/[\w.-]+$/.test(repo)) return `https://github.com/${repo.replace(/^github:/, '')}`;
  return repo.replace(/^git\+/, '').replace(/^git:\/\//, 'https://').replace(/\.git$/, '');
};

const authorName = (author) => (typeof author === 'string' ? author : author?.name);

/** Lizenztexte (LICENSE, NOTICE, …) eines Paketverzeichnisses */
function licenseTexts(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(file => LICENSE_FILE.test(file) || LICENSE_FILE_PREFIX.test(file))
    .sort()
    .map(file => ({ file, text: fs.readFileSync(path.join(dir, file), 'utf8').trim() }));
}

function packageEntry(dir) {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const license = typeof pkg.license === 'string' ? pkg.license : pkg.license?.type ?? 'unbekannt';
  return {
    name: pkg.name,
    version: pkg.version,
    license,
    author: authorName(pkg.author),
    homepage: repositoryUrl(pkg),
    texts: licenseTexts(dir)
  };
}

/** Fehlt der Lizenztext im Paket, den Standardtext der angegebenen Lizenz mit Hinweis anhängen */
function withFallbackText(entry) {
  if (entry.texts.length || !STANDARD_TEXTS[entry.license]) return entry;
  return {
    ...entry,
    note: 'Dem Paket liegt kein Lizenztext bei; angezeigt wird der Standardtext der angegebenen Lizenz. Rechteinhaber: siehe Projektseite.',
    texts: [{ file: entry.license, text: STANDARD_TEXTS[entry.license] }]
  };
}

/** Liste aller Einträge (sortiert, ohne Duplikate) zu den gegebenen Paketverzeichnissen */
export function collectLicenses(root, packageDirs) {
  const dirs = new Map(packageDirs.map(dir => [path.resolve(dir), true]));
  for (const name of EXTRA_PACKAGES) dirs.set(path.join(root, 'node_modules', name), true);

  const entries = new Map();
  for (const dir of dirs.keys()) {
    if (!fs.existsSync(path.join(dir, 'package.json'))) continue;
    const entry = packageEntry(dir);
    // Pakete ohne Namen sind Hilfsdateien (z. B. "type": "module"-Marker in Unterordnern)
    if (!entry.name || entry.name === 'shifthappens') continue;
    if (NOTES[entry.name]) entry.note = NOTES[entry.name];
    entries.set(`${entry.name}@${entry.version}`, withFallbackText(entry));
  }
  for (const extra of EXTRA_ENTRIES) {
    const { licenseFrom, ...entry } = extra;
    const texts = licenseFrom
      ? licenseTexts(path.join(root, 'node_modules', licenseFrom)).filter(t => /^licen/i.test(t.file))
      : entry.texts;
    entries.set(entry.name, { ...entry, texts });
  }
  return [...entries.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Laufzeit-Abhängigkeiten rekursiv ab package.json (Näherung für den Entwicklungsserver) */
export function runtimeDependencyDirs(root) {
  const seen = new Set();
  const visit = (name, fromDir) => {
    let dir = fromDir;
    // Node-Auflösung: node_modules im eigenen Verzeichnis, dann in den übergeordneten
    while (true) {
      const candidate = path.join(dir, 'node_modules', name);
      if (fs.existsSync(path.join(candidate, 'package.json'))) { dir = candidate; break; }
      const parent = path.dirname(dir);
      if (parent === dir) return;
      dir = parent;
    }
    if (seen.has(dir)) return;
    seen.add(dir);
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    for (const dep of Object.keys(pkg.dependencies ?? {})) visit(dep, dir);
  };
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  for (const dep of Object.keys(pkg.dependencies ?? {})) visit(dep, root);
  return [...seen];
}

/** Vite-Plugin: licenses.json im Build erzeugen bzw. im Entwicklungsserver ausliefern */
export function thirdPartyLicenses() {
  let root = process.cwd();
  let base = '/';
  return {
    name: 'third-party-licenses',
    configResolved(config) {
      root = config.root;
      base = config.base;
    },
    configureServer(server) {
      server.middlewares.use(`${base}${OUTPUT_FILE}`, (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(collectLicenses(root, runtimeDependencyDirs(root))));
      });
    },
    generateBundle() {
      const dirs = new Set();
      for (const id of this.getModuleIds()) {
        const found = packageFromModuleId(id);
        if (found) dirs.add(found.dir);
      }
      this.emitFile({
        type: 'asset',
        fileName: OUTPUT_FILE,
        source: JSON.stringify(collectLicenses(root, [...dirs]))
      });
    }
  };
}
