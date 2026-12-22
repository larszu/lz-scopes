"""Download list for the people of the simulator: which files of Microsoft Rocketbox (MIT) are needed.

  gh api 'repos/microsoft/Microsoft-Rocketbox/git/trees/master?recursive=1' > tree.json
  python3 people-files.py tree.json > list.txt        # one "URL target" per line
  while read -r url to; do curl -sfL --create-dirs -o "<source>/$to" "$url"; done < list.txt"""
import json, sys
FILES = {x['path'] for x in json.load(open(sys.argv[1]))['tree'] if x['type'] == 'blob'}
BASE = 'https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/'
AVATARS = {
    'playerM': 'Adults/Male_Adult_20', 'playerF': 'Adults/Female_Adult_08', 'director': 'Adults/Female_Adult_14', 'sound': 'Adults/Male_Adult_09',
    'presenter': 'Professions/Business_Female_02', 'guest': 'Adults/Male_Adult_08', 'floorManager': 'Adults/Male_Adult_12',
    'operator1': 'Adults/Male_Adult_11', 'operator2': 'Adults/Female_Adult_12', 'operator3': 'Adults/Male_Adult_04'}
CLIPS = '''idle_neutral_01 idle_breathe_01 idle_look_around_01 walk_neutral run_neutral sit_table_idle_neutral_01 sit_chair_idle_neutral_01
sit_table_idle_look_around gestic_talk_neutral_01 gestic_talk_neutral_03 gestic_talk_relaxed_01 gestic_listen_neutral_01 gestic_listen_accept_01 moderate_01
work_table work_mid claphands_01 wave_01 gestic_presentation_left_01 crouch_idle hold_bag_idle hold_bag_idle_01'''.split()
out = []
for role, a in AVATARS.items():
    for p in sorted(FILES):
        if p.startswith(f'Assets/Avatars/{a}/') and (p.endswith(a.split('/')[1] + '.fbx') or (p.endswith('.tga') and 'specular' not in p)): out.append((p, f"src/{role}__{p.split('/')[-1]}"))
for g in 'mf':
    for c in CLIPS:
        for p in sorted(FILES):
            if p.startswith('Assets/Animations/all_animations_max_motextr_static/') and p.endswith(f'/{g}_{c}.max.fbx'): out.append((p, f'anim/{g}_{c}.fbx'))
for p, to in out: print(BASE + p.replace(' ', '%20'), to)
