"""Validate canonical gameplay inputs and record their immutable source hashes."""
from pathlib import Path
import hashlib
import json

root=Path(__file__).resolve().parents[1]
sources=[*sorted((root/'design').glob('*.json')),*sorted((root/'rules').glob('ch*.json')),*sorted((root/'objectives').glob('ch*.json'))]
sources.extend(root/'objectives'/name for name in ('campaign_goals.json','system_goals.json','optional_goals.json','session_goals.json'))
economy=json.loads((root/'design/economy_parameters.json').read_text(encoding='utf-8'))
assert len(economy['products'])==12 and len(economy['staff']['roles'])==12
assert len(economy['contracts']['definitions'])==12 and len(economy['stages'])==6
research=json.loads((root/'design/research_parameters.json').read_text(encoding='utf-8'))
assert len(research['research'])==12
market=json.loads((root/'design/market_parameters.json').read_text(encoding='utf-8'))
assert len(market['issuers'])==6 and market['model']['cashOut'] is False
goals=[]
for name in ('campaign_goals.json','system_goals.json','optional_goals.json','session_goals.json'):
    data=json.loads((root/'objectives'/name).read_text(encoding='utf-8'))
    goals.extend(data if isinstance(data,list) else data['goals'])
assert len(goals)==147 and len({goal['id'] for goal in goals})==147
assert all(goal['reward']['cashMinor']==(4000 if goal['id']=='Q01' else 0) for goal in goals)
hashes={source.relative_to(root).as_posix():hashlib.sha256(source.read_bytes()).hexdigest() for source in sources}
authority={'economyVersion':'1.0','contentVersion':'1.0','saveSchemaVersion':1,'currency':'fictional_C','sourceSha256':hashes,
           'contentCounts':{'officeStages':6,'departmentStaff':12,'coordinators':1,'products':12,'research':12,'contracts':12,'mainQuests':30,'goals':147,'achievements':24,'issuers':6,'events':3,'endings':3}}
folder=root/'src/content/generated';folder.mkdir(parents=True,exist_ok=True)
(folder/'runtime-authority.json').write_text(json.dumps(authority,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'status':'PASS','sources':len(hashes),'goals':147,'contentVersion':'1.0'}))
