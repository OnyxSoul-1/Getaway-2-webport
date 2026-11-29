#!/usr/bin/env python3
"""Export a small explicitly selected experimental roster from a supplied APK.

Wheel pivots/ranges come from the same observed transforms as export_car. The
handling tiers are prototype guesses, not recovered game balance or unlock data.
"""
import json
from pathlib import Path
import sys
from .bar import load_archive, parse_bar, extract_entry
from .export_car import export_car, node_info
from .pxc_mesh import meshes_from_pxc

ROSTER = [('50sCruiser','50s Cruiser','medium'), ('90sSedan','90s Sedan','medium'),
          ('Ambulance','Ambulance','slow'), ('AmericanTruck','American Truck','slow'),
          ('Beamer','Beamer','fast'), ('Bigwing','Bigwing','fast'),
          ('Taxi','Taxi','medium'), ('Muscle','Muscle','fast'), ('RallyMaster','Rally Master','fast'),
          ('HotRod','Hot Rod','fast'), ('MonsterTruck','Monster Truck','slow'),
          ('Hippie_Van','Hippie Van','medium'), ('Sportcar','Sport Car','fast'),
          ('Pickup_Old','Old Pickup','slow'), ('Limousine','Limousine','slow')]

def parts_for(data):
    meshes, _ = meshes_from_pxc(data, with_offsets=True, with_uv=True)
    selected=[]
    for vertices, _, offset, _ in meshes:
        node=node_info(data,offset)
        if node:
            name,translation=node
            selected.append((name,vertices,translation))
    floor=min(v[1]+t[1] for _,verts,t in selected for v in verts)
    result=[]; start=0
    for name,verts,t in selected:
        result.append({'name':name,'start':start,'count':len(verts),
                       'pivot':[t[0],t[1]-floor,t[2]]})
        start+=len(verts)
    return result

def main():
    if len(sys.argv)!=3:
        raise SystemExit('Usage: python3 -m tools.export_roster input.apk output_directory')
    archive=load_archive(sys.argv[1],'assets/data.bar'); entries=parse_bar(archive)
    out=Path(sys.argv[2]);out.mkdir(parents=True,exist_ok=True)
    roster=[]
    for ident,label,tier in ROSTER:
        source=f'data/models/Car_{ident}.pxc'
        raw=extract_entry(archive,entries,source,True)
        geometry,names,skipped=export_car(raw)
        if names != {'body','Wheel_FL','Wheel_FR','Wheel_RL','Wheel_RR'} or skipped:
            raise ValueError(f'{source} does not match the expected five mesh layout')
        path=f'{ident}.g2map'
        (out/path).write_bytes(geometry)
        roster.append({'id':ident,'label':label,'tier':tier,'file':path,'parts':parts_for(raw)})
    (out/'roster.json').write_text(json.dumps(roster,indent=2)+'\n',encoding='utf8')
    print(f'Exported {len(roster)} experimental vehicles')
if __name__=='__main__': main()
