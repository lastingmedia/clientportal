import sys,re
log=open(sys.argv[1]).read()
to,mode=sys.argv[2],sys.argv[3]
blocks=[b for b in re.split(r'\n?\[mail\] to=',log)[1:] if b.split('\n',1)[0].strip()==to and 'since your last email' in b]
if mode=='count': print(len(blocks))
elif mode=='last': print('[mail] to='+blocks[-1] if blocks else '')
