"""Guarded portable rehearsal. No registry, global config, server, game or user profile access."""
import argparse, hashlib, json, os, pathlib, stat, sys, zipfile, re, io
Path=pathlib.Path
V='2.9.1'
OLD='33deed7029729725a7d88e2bdc603984b0df0608e65eb10e3fd6a9e082ce27f7'
FREEZE='8ab24eb76a7c1455ac82b4766be8514b637e9cd9acf5e96b8fcb8fdc281a2299'
MAN='AInvil-basic.manifest.json'
MARK='.ainvil-rc1-lab'
sha=lambda b:hashlib.sha256(b).hexdigest()
pin=lambda v:sha(json.dumps(v,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode('utf8'))
def require(ok,reason):
    if not ok:raise ValueError(reason)
def safe_name(name):
    parts=name.split('/')
    require(len(name)<=220 and all(e and e not in ('.','..') and e==e.rstrip(' .') and not re.search(r'[:\\*?"<>|\x00-\x1f]',e) and not re.match(r'^(con|prn|aux|nul|com\d|lpt\d)(\.|$)',e,re.I) for e in parts),'unsafe relative path')
def real(p):
    statinfo=p.lstat()
    require(not getattr(statinfo,'st_file_attributes',0)&stat.FILE_ATTRIBUTE_REPARSE_POINT and not p.is_symlink(),'reparse / link refused')
    require(stat.S_ISDIR(statinfo.st_mode) or (stat.S_ISREG(statinfo.st_mode) and statinfo.st_nlink==1),'special / hard link refused')
def boundary(target):
    require(os.name=='nt' and target.is_absolute() and re.fullmatch('[A-Za-z]:',target.drive) and len(target.parts)>=4 and '..' not in target.parts,'explicit local Windows lab path required')
    for elem in target.parts[1:]:
        safe_name(elem)
        require(elem.casefold() not in ('.codex','appdata','windows','program files','program files (x86)','programdata'), 'protected tree')
    for x in reversed(list(target.parents)):real(x)
    marker=target.parent/MARK
    real(marker)
    require(marker.is_file() and marker.read_text('utf-8-sig').strip()=='AInvil-RC1-Rehearsal','missing rehearsal sentinel')
    require(not Path(__file__).resolve().is_relative_to(target),'run the detached installer outside target')
    if os.path.lexists(target):real(target);require(target.is_dir(),'target is not a directory')
def tree(folder):
    real(folder);out={}
    def walk(d):
        for f in d.iterdir():
            real(f)
            if f.is_dir():walk(f)
            else:out[f.relative_to(folder).as_posix()]=f.read_bytes()
    walk(folder)
    return out
def rc3(data):
    require(len(data)==638 and pin({k:sha(v) for k,v in data.items()})==OLD,'expected pristine isolated RC3 tree only; preserve any user files separately')
def verify(files):
    require('SOURCE-FREEZE.json' in files and sha(files['SOURCE-FREEZE.json'])==FREEZE,'freeze pin mismatch')
    require(files.get('portable.py')==Path(__file__).read_bytes(),'installer does not match detached copy')
    freeze=json.loads(files['SOURCE-FREEZE.json'])
    require(freeze['platformVersion']==V and pin(freeze['files'])==freeze['sourceDigest'],'invalid managed freeze')
    info=json.loads(files[MAN]);rows=info['files']
    require(info['version']==V and info['kind']=='basic' and pin(rows)==info['sourceDigest'],'manifest version/digest')
    expected=freeze['files']
    require(len(files)==len(rows)+1==len(expected)+3,'incomplete or mixed payload')
    require(set(files)=={x['path'] for x in rows}|{MAN}=={x['path'] for x in expected}|{MAN,'SOURCE-FREEZE.json','portable.py'},'file set mismatch')
    for e in expected+rows:
        b=files[e['path']]
        require(len(b)==e['bytes'] and sha(b)==e['sha256'],'content mismatch: '+e['path'])
    require(json.loads(files['plugins/ainvil/.codex-plugin/plugin.json'])['version']==V,'wrong plugin version')
    return info['sourceDigest']
def source(path,digest):
    real(path)
    require(path.is_file() and path.stat().st_size < 64*1024*1024,'invalid archive')
    b=path.read_bytes()
    require(digest and digest.lower()==sha(b),'archive SHA-256 mismatch')
    with zipfile.ZipFile(io.BytesIO(b)) as z:
        infos=z.infolist()
        require(len(infos)<=1000 and sum(i.file_size for i in infos)<=96*1024*1024,'archive limit')
        seen=set();docs={}
        for i in infos:
            safe_name(i.orig_filename)
            require(i.orig_filename==i.filename and not i.is_dir() and i.filename.casefold() not in seen and not stat.S_ISLNK(i.external_attr>>16),'invalid archive member')
            seen.add(i.filename.casefold());docs[i.filename]=z.read(i)
        verify(docs)
        return docs
def run():
    cli=argparse.ArgumentParser()
    cmds=cli.add_subparsers(dest='cmd',required=True)
    for op in ['install','upgrade','verify','rollback']:
        c=cmds.add_parser(op)
        if op in ('install','upgrade'):c.add_argument('zip',type=Path);c.add_argument('--sha256',required=True)
        c.add_argument('target',type=Path)
    o=cli.parse_args();t=o.target
    boundary(t)
    peer=lambda s:t.with_name(t.name+s)
    backup,retired,staged,empty=[peer(s) for s in ('.rc3-backup','.rc1-retired','.rc1-stage','.rc1-empty')]
    if o.cmd=='verify':return dict(sourceDigest=verify(tree(t)),version=V)
    if o.cmd=='rollback':
        rc3(tree(backup))
        require(not os.path.lexists(retired),'retired slot occupied')
        if t.exists():
            live=tree(t)
            require('SOURCE-FREEZE.json' in live and sha(live['SOURCE-FREEZE.json'])==FREEZE,'not this candidate; preserve and inspect manually')
            os.rename(t,retired)
        try:os.rename(backup,t)
        except Exception:
            if retired.exists() and not t.exists():os.rename(retired,t)
            raise
        rc3(tree(t))
        return dict(version='2.8.0-rc.3',scope='638 restored; candidate retained separately where present')
    require(not any(os.path.lexists(q) for q in [backup,retired,staged,empty]),'nonempty rehearsal staging/backup slot; inspect before proceeding')
    payload=source(o.zip,o.sha256)
    if o.cmd=='upgrade':rc3(tree(t))
    else:require(not t.exists() or not any(t.iterdir()),'clean install requires empty or absent target')
    staged.mkdir()
    for n,b in payload.items():
        dest=staged/n;dest.parent.mkdir(parents=True,exist_ok=True)
        with dest.open('xb') as fd:fd.write(b)
    verify(tree(staged));boundary(t)
    if o.cmd=='upgrade':rc3(tree(t));os.rename(t,backup)
    elif t.exists():require(not any(t.iterdir()),'target changed before publication');os.rename(t,empty)
    try:os.rename(staged,t)
    except Exception:
        prev=backup if o.cmd=='upgrade' else empty
        if prev.exists() and not t.exists():os.rename(prev,t)
        raise
    return dict(version=V,files=len(payload),sourceDigest=verify(tree(t)),mode='portable offline; no registration')
if __name__=='__main__':
    try:print(json.dumps(dict(status='OK',**run())))
    except Exception as err:print(json.dumps(dict(status='STOP',reason=str(err))),file=sys.stderr);sys.exit(2)


