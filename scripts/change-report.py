"""Journal cumulatif des changements, avec déduplication par fichier et SHA-256.

Exécuter après une intervention : python scripts/change-report.py
Artifact Tool est utilisé depuis le runtime Codex ; openpyxl lit et vérifie le fichier.
Sans ce runtime, le générateur conserve un mode de secours openpyxl pour l'exploitation locale.
"""
from pathlib import Path
from datetime import datetime, date
import hashlib
import os
import argparse
import json
import subprocess
import sys
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.worksheet.table import Table, TableStyleInfo

ROOT = Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser()
parser.add_argument('--intervention',default='Lots 2 à 8 — fonctions sociales')
parser.add_argument('--date',type=date.fromisoformat,default=date.today())
parser.add_argument('--details',type=Path,help='JSON optionnel : fichier -> [description, raison]')
args=parser.parse_args()
details=json.loads(args.details.read_text(encoding='utf-8')) if args.details else {}
DEST = ROOT / 'rapport_changes_plugsocial.xlsx'
EXCLUDED = {'.git', 'node_modules', '.next', '.pgdata', '.local', 'dist', 'generated', 'test-results', 'playwright-report'}
GROUPS = [
    ('packages/core/src/adapters', 'Adaptateur de réseau : publication, médias, lecture et droits disponibles', 'Raccorder les API officielles en distinguant capacités, erreurs et livraisons incertaines.'),
    ('packages/core/src/operations', 'Services partagés et confirmations immuables', 'Donner au dashboard et au MCP les mêmes règles, sans envoi implicite.'),
    ('packages/core/src/posts', 'Brouillons, programmation, révisions et déduplication', 'Reprendre les posts approuvés et éviter la double publication concurrente.'),
    ('packages/core/src/automations', 'Automatisations, séquences et diffusions cadencées', 'Exécuter seulement les règles activées et respecter les fenêtres de réponse.'),
    ('packages/core/src/analytics', 'Collecte et agrégation des statistiques', 'Conserver les relevés et distinguer une mesure absente d’un zéro.'),
    ('packages/core/src/inbox', 'Messagerie unifiée et fenêtres de conversation', 'Dédupliquer les événements et arrêter les séquences à la réponse du contact.'),
    ('packages/core/src/media', 'Archivage local et médias Supabase temporaires', 'Préserver l’original local et nettoyer la copie cloud après délivrance.'),
    ('packages/mcp', 'Serveur MCP HTTP et pont stdio', 'Piloter les mêmes services depuis les clients IA avec confirmation des actions publiques.'),
    ('apps/relay', 'Relais Cloudflare signé et redirections OAuth fixes', 'Recevoir les événements externes sans exposer le PC.'),
    ('packages/shared', 'Chiffrement AES-GCM et contrats partagés', 'Protéger les jetons sociaux dans la base cloud et centraliser les contraintes.'),
    ('packages/db', 'Schéma Prisma, migrations, RLS et initialisation', 'Stocker le socle relationnel et interdire les accès API publics directs.'),
    ('packages/core/src/auth', 'Authentification propriétaire et sessions révocables', 'Protéger le dashboard avec verrouillage persistant des tentatives.'),
    ('packages/core/src/settings', 'Service de profil et fuseau horaire', 'Enregistrer les réglages avec validation côté serveur.'),
    ('packages/core/src/health', 'Lecture de santé des services et files', 'Afficher des mesures réelles sans exposer les secrets.'),
    ('packages/core', 'Services métier partagés et contrats des adaptateurs', 'Appliquer les mêmes règles dans le dashboard, le worker et le MCP.'),
    ('apps/web/src/components/ui', 'Composant officiel shadcn/ui, import utilitaire local', 'Créer une interface cohérente et accessible.'),
    ('apps/web/src', 'Écran, formulaire ou route du dashboard personnel', 'Composer, programmer et traiter les interactions depuis une interface responsive avec confirmations.'),
    ('apps/worker', 'Worker pg-boss distinct et heartbeat', 'Assurer la maintenance et rendre son état visible dans le dashboard.'),
    ('tests', 'Recette des plateformes, approbations, workflows et services locaux', 'Vérifier les invariants sur PostgreSQL et Chromium ; transports fournisseurs simulés.'),
    ('scripts', 'Outil local de préparation, exploitation ou suivi', 'Rendre le démarrage et les vérifications reproductibles sans secrets affichés.'),
    ('Docs', 'Documentation, état, réutilisation ou preuves', 'Tracer le périmètre livré, les décisions et les limites vérifiées.'),
]

wb = load_workbook(DEST) if DEST.exists() else Workbook()
ws = wb.active
ws.title = 'Changements'
headers = ['Date', 'Fichier modifié', 'Description du changement', 'Raison / valeur ajoutée', 'Intervention', 'SHA-256']
if ws.max_row == 1 and ws['A1'].value is None:
    for index, value in enumerate(headers, 1):
        ws.cell(1, index, value)
known = {row[1]:row[5] for row in ws.iter_rows(min_row=2, values_only=True)}
paths = []
for directory, directories, filenames in os.walk(ROOT):
    directories[:] = [d for d in directories if d not in EXCLUDED]
    for filename in filenames:
        path = Path(directory) / filename
        if filename.startswith('.env') and filename != '.env.example':
            continue
        public_asset = path.suffix in {'.svg', '.png', '.ico'} and path.is_relative_to(ROOT / 'apps/web/public')
        if public_asset or path.suffix in {'.ts', '.tsx', '.mts', '.mjs', '.cjs', '.js', '.html', '.json', '.yaml', '.yml', '.toml', '.sql', '.prisma', '.css', '.ps1', '.py', '.md'} or filename in {'.gitignore', '.env.example', '.prettierignore'}:
            if filename.endswith('.tsbuildinfo') or filename == 'architecture-socialplug-perso.md':
                continue
            paths.append(path)
new_rows = []
for path in sorted(paths):
    relative = path.relative_to(ROOT).as_posix()
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    if known.get(relative)==digest:
        continue
    description, reason = 'Configuration et dépendances du monorepo', 'Installer et exploiter les huit lots du projet personnel selon l’architecture.'
    for prefix, desc, why in GROUPS:
        if relative.startswith(prefix):
            description, reason = desc, why
            break
    if relative in details:
        description,reason=details[relative]
    new_rows.append([args.date.isoformat(), relative, description, reason, args.intervention, digest])
artifact = Path.home()/'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/@oai/artifact-tool/dist/artifact_tool.mjs'
if DEST.exists() and artifact.exists():
    old_rows=list(ws.iter_rows(values_only=True))
    data_path=ROOT/'.local/change-report-rows.json'
    data_path.parent.mkdir(exist_ok=True)
    data_path.write_text(json.dumps(new_rows,ensure_ascii=False),encoding='utf-8')
    result=subprocess.run(['node',str(ROOT/'scripts/change-report.mjs'),str(data_path),str(artifact)],cwd=ROOT)
    check=load_workbook(DEST)
    # Le moteur peut retourner un code d'arrêt Windows après l'export réussi.
    assert list(check.active.iter_rows(max_row=len(old_rows),values_only=True))==old_rows
    assert check.active.max_row==len(old_rows)+len(new_rows)
    assert all(isinstance(r[0].value,datetime) for r in check.active.iter_rows(min_row=2))
    assert check.active.tables['ChangesTable'].ref==f'A1:F{check.active.max_row}'
    assert check.active.freeze_panes=='C2'
    assert all(len(r[5].value)==64 for r in check.active.iter_rows(min_row=2))
    print(f'Journal vérifié : {check.active.max_row-1} changements, historique préservé, table et dates natives. Moteur Artifact Tool.')
    sys.exit(0)
for row in new_rows:
    ws.append([datetime.fromisoformat(row[0]),*row[1:]])
ws.freeze_panes = 'C2'
ws.sheet_view.showGridLines = False
for cell in ws[1]:
    cell.fill = PatternFill('solid', fgColor='12305A')
    cell.font = Font(name='Arial', size=11, bold=True, color='FFFFFF')
    cell.alignment = Alignment(vertical='center', wrap_text=True)
ws.row_dimensions[1].height = 32
for row in ws.iter_rows(min_row=2):
    for cell in row:
        cell.font = Font(name='Arial', size=11, color='172B4D')
        cell.alignment = Alignment(vertical='top', wrap_text=True)
    row[0].number_format = 'dd/mm/yyyy'
    ws.row_dimensions[row[0].row].height = 58
for column, width in {'A': 13, 'B': 65, 'C': 58, 'D': 64, 'E': 24, 'F': 68}.items():
    ws.column_dimensions[column].width = width
if 'ChangesTable' in ws.tables:
    ws.tables['ChangesTable'].ref = f'A1:F{ws.max_row}'
else:
    table = Table(displayName='ChangesTable', ref=f'A1:F{ws.max_row}')
    table.tableStyleInfo = TableStyleInfo(name='TableStyleMedium2', showRowStripes=True)
    ws.add_table(table)
wb.save(DEST)
check = load_workbook(DEST)
assert check.active.max_row == ws.max_row
assert all(isinstance(r[0].value, datetime) for r in check.active.iter_rows(min_row=2))
assert all(len(r[5].value) == 64 for r in check.active.iter_rows(min_row=2))
print(f'Journal vérifié : {ws.max_row - 1} changements, dates natives, table filtrable et empreintes SHA-256.')
