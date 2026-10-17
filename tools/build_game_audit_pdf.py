"""Create the evidence-based game improvement report; preserve prior PDFs."""
from pathlib import Path
from html import escape
import hashlib
import json
import re
import sys
import subprocess
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import BaseDocTemplate, Frame, PageTemplate, Paragraph, Spacer, PageBreak, Table, TableStyle, Image
from reportlab.platypus.tableofcontents import TableOfContents
from pypdf import PdfReader
from PIL import Image as PILImage, ImageDraw, ImageFont
from build_research_pdfs import W, H, CW, MARGIN, NAVY, INK, TEAL, LIGHT, GRAY, LINE, PAPER, styles

sys.stdout.reconfigure(encoding='utf-8')
root=Path(__file__).resolve().parents[1]
resolved='--resolved' in sys.argv
document_version='1.1' if resolved else '1.0'
review_date='2026.10.17' if resolved else '2026.10.14'
cover_date='2026년 10월 17일' if resolved else '2026년 10월 14일'
pdf=root/('output/pdf/회사키우기_개선결과_v1.1.pdf' if resolved else 'output/pdf/회사키우기_부족한점및개선계획_v1.0.pdf')
rendered=root/('tmp/pdfs/improvements/rendered' if resolved else 'tmp/pdfs/audit/rendered');rendered.mkdir(parents=True,exist_ok=True)
styles['body']=ParagraphStyle('audit_body',parent=styles['body'],leading=16,spaceAfter=6)
styles['audit_chapter']=ParagraphStyle('audit_chapter',fontName='KoreanBold',fontSize=20,leading=30,textColor=NAVY,spaceAfter=14,keepWithNext=True,wordWrap='CJK')
styles['audit_heading']=ParagraphStyle('audit_heading',fontName='KoreanBold',fontSize=13,leading=20,textColor=NAVY,spaceBefore=13,spaceAfter=8,keepWithNext=True,wordWrap='CJK')
styles['audit_smallheading']=ParagraphStyle('audit_smallheading',fontName='KoreanBold',fontSize=10.8,leading=17,textColor=TEAL,spaceBefore=8,spaceAfter=5,keepWithNext=True,wordWrap='CJK')
styles['audit_code']=ParagraphStyle('audit_code',fontName='Korean',fontSize=8.5,leading=13,textColor=GRAY,wordWrap='CJK',spaceAfter=7)

def inline(value):
    text=escape(str(value).replace('\u2011','-').replace('\u2013','-').replace('\u2014','-'))
    text=re.sub(r'`([^`]+)`',r'<font color="#087f82">\1</font>',text)
    text=re.sub(r'\*\*([^*]+)\*\*',r'<b>\1</b>',text)
    text=re.sub(r'\[([^\]]+)\]\((https?://[^)]+)\)',r'<link href="\2" color="#087f82">\1</link>',text)
    return text

def para(value,style='body',bullet=None):
    return Paragraph(inline(value).replace('\n','<br/>'),styles[style],bulletText=bullet)

class AuditDoc(BaseDocTemplate):
    def __init__(self):
        super().__init__(str(pdf),pagesize=(W,H),leftMargin=MARGIN,rightMargin=MARGIN,topMargin=57,bottomMargin=47,title=f'회사키우기 개선 결과 v{document_version}',author='회사키우기 구현 및 품질 검토',allowSplitting=True)
        self.addPageTemplates(PageTemplate(id='audit',frames=Frame(MARGIN,47,CW,H-104,leftPadding=0,rightPadding=0,topPadding=0,bottomPadding=0),onPage=self.decorate))
    def decorate(self,canvas,doc):
        canvas.saveState();canvas.setFillColor(PAPER);canvas.rect(0,0,W,H,fill=1,stroke=0)
        canvas.setFillColor(TEAL);canvas.rect(MARGIN,H-28,28,3,fill=1,stroke=0);canvas.setFont('Korean',8);canvas.setFillColor(GRAY)
        canvas.drawString(MARGIN+39,H-30,f'회사키우기 | QUALITY & IMPROVEMENT REVIEW | v{document_version}')
        canvas.setStrokeColor(LINE);canvas.line(MARGIN,35,W-MARGIN,35)
        canvas.drawString(MARGIN,23,f'{review_date} | 확인한 문제 · 설계 가설 · 검증 한계 구분')
        canvas.drawRightString(W-MARGIN,23,f'{doc.page:03d}');canvas.restoreState()
    def afterFlowable(self,item):
        if isinstance(item,Paragraph) and hasattr(item,'bookmark'):
            self.canv.bookmarkPage(item.bookmark);level=0 if item.style.name=='audit_chapter' else 1
            self.canv.addOutlineEntry(item.getPlainText(),item.bookmark,level,False)
            if level==0:self.notify('TOCEntry',(0,item.getPlainText(),self.page,item.bookmark))

heading_count=0
def heading(value,level=0):
    global heading_count
    heading_count+=1
    item=para(value,'audit_chapter' if level==0 else 'audit_heading');item.bookmark=f'audit-heading-{heading_count}';return item

def table(rows):
    count=len(rows[0]);weights=([.22,.78] if count==2 else [.22,.30,.48] if count==3 else [.15,.35,.30,.20] if count==4 else [1/count]*count)
    if count==3 and ('감사' in rows[0][0] or rows[0][0]=='ID'):weights=[.15,.49,.36]
    if count==3 and rows[0][0]=='검증':weights=[.31,.25,.44]
    if count==4 and rows[0][-1]=='현재 판정':weights=[.13,.43,.28,.16]
    result=Table([[para(cell,'cellhead' if index==0 else 'cell') for cell in row] for index,row in enumerate(rows)],colWidths=[CW*w for w in weights],repeatRows=1,hAlign='LEFT')
    commands=[('BACKGROUND',(0,0),(-1,0),NAVY),('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),7),('RIGHTPADDING',(0,0),(-1,-1),7),('TOPPADDING',(0,0),(-1,-1),7),('BOTTOMPADDING',(0,0),(-1,-1),8)]
    for index in range(1,len(rows)):commands.extend([('BACKGROUND',(0,index),(-1,index),colors.white if index%2 else LIGHT),('LINEBELOW',(0,index),(-1,index),.4,LINE)])
    result.setStyle(TableStyle(commands));return result

def markdown(file):
    result=[];lines=file.read_text(encoding='utf-8').splitlines();index=0;code=False
    while index<len(lines):
        line=lines[index].strip();index+=1
        if not line:continue
        if line.startswith('```'):code=not code;continue
        if code:result.append(para(line,'audit_code'));continue
        if line.startswith('# '):continue
        if line.startswith('## '):result.append(heading(line[3:],1));continue
        if line.startswith('### '):result.append(para(line[4:],'audit_smallheading'));continue
        if line.startswith('|'):
            rows=[]
            while True:
                row=[cell.strip() for cell in line.strip('|').split('|')]
                if not all(re.fullmatch(r':?-+:?',cell.replace(' ','')) for cell in row):rows.append(row)
                if index>=len(lines) or not lines[index].strip().startswith('|'):break
                line=lines[index].strip();index+=1
            if rows and all(len(row)==len(rows[0]) for row in rows):result.extend([table(rows),Spacer(1,10)])
            else:result.extend(para(' / '.join(row)) for row in rows)
            continue
        if line.startswith(('- ','* ')):result.append(para(line[2:],bullet='-'));continue
        if line=='---':result.append(Spacer(1,10));continue
        result.append(para(line))
    return result

inputs=[
 ('01 · 최종 판단과 개선 순서','docs/audit-summary.md'),
 ('02 · 경제·진행·목표·장기 플레이','docs/audit-economy.md'),
 ('03 · 사용성·접근성·시각·음향','docs/audit-ux.md'),
 ('04 · 저장·성능·운영·검증','docs/audit-operations.md'),
 ('05 · 가상 시장과 자사 상장의 사용성','docs/audit/market-ipo-usability.md'),
 ('06 · 실행 검증과 확인하지 못한 범위','docs/verification.md'),
]
if resolved:
    inputs=[
     ('01 · 전체 개선 항목과 해결 상태','docs/improvement-resolution.md'),
     ('02 · 경제·콘텐츠·진행 개편 규칙','docs/improvements-economy.md'),
     ('03 · 사용성·접근성·조작 개선','docs/improvements-ux.md'),
     ('04 · 저장·오프라인·음향·장면 성능','docs/improvements-runtime.md'),
     ('05 · 장기 기록과 검증 체크포인트','docs/improvements-history.md'),
     ('06 · 실행기·배포·운영·수용 절차','docs/improvements-operations.md'),
     ('07 · 사무실의 실제 화면 검토','docs/improvements-visual-review.md'),
     ('08 · 최종 실행 검증과 남은 수용 범위','docs/verification.md'),
    ]
for _,name in inputs:
    if not (root/name).is_file():raise SystemExit(f'감사 원고가 없습니다: {name}')
content=[Spacer(1,17),para('GAME QUALITY REVIEW','callout_title'),Spacer(1,8),para('회사키우기\n개선 구현과 검증 결과' if resolved else '회사키우기\n부족한 점과 개선 계획','cover_title'),para('감사 58항목을 기준으로 한 개정 기록\n실제 변경 · 새 규칙 · 원본 보존 · 실행 증거 · 남은 수용 시험' if resolved else '실제 게임을 기준으로 한 문제 목록\n근거 · 사용자 영향 · 우선순위 · 개선안 · 검증 기준','cover_subtitle'),Spacer(1,20)]
art=root/'assets/imagegen/v1/extras/TITLE01_key_art.png'
content.extend([Image(str(art),width=CW,height=CW*2/3),Spacer(1,16),para(f'{cover_date} | v{document_version} | 코드 개선과 실제 수용 검증을 구분','callout_title'),para('게임을 실제로 개편하고 기존 백업·원장·147개 목표를 보존했습니다. 자동화할 수 있는 실행 검증과 실제 기기·사람의 수용 평가를 명확히 구분합니다.' if resolved else '실제 코드·정본 규칙·정상 명령 기반 재생·브라우저 화면을 검토했습니다. 이용자 전체의 재미나 상용 출시 준비를 입증하는 문서는 아닙니다.'),PageBreak(),heading('문서 안내와 목차')])
content.append(para('확인된 결함과 개선 가설을 구분합니다. P0은 데이터·경제의 중대 손상, P1은 출시 전 또는 다음 버전에서 먼저 다룰 품질 과제, P2는 플레이 경험과 콘텐츠 확장입니다. 이미 수정한 문제는 해결 이력으로만 기록합니다. 현재 버전의 개인 플레이 범위 밖인 계정·결제·공유 시장을 미구현 버그로 분류하지 않습니다.'))
toc=TableOfContents();toc.levelStyles=[ParagraphStyle('audit_toc',fontName='Korean',fontSize=10.2,leading=20,textColor=INK,wordWrap='CJK')];content.extend([toc,PageBreak()])
for index,(title,name) in enumerate(inputs):
    if index:content.append(Spacer(1,22))
    content.extend([heading(title),para(f'검토 원고: {name}','small')])
    if resolved and name=='docs/improvements-visual-review.md':
        proof=root/'output/game/office-review/1117def79fccedc6/pc-stage-6-max-staff-six-decor-default-canvas.png'
        picture=PILImage.open(proof)
        content.extend([Spacer(1,10),Image(str(proof),width=CW,height=CW*picture.height/picture.width),para('실제 최종 화면 · ACT 6 · 정상 고용한 직원 12명과 실제 소유 장식 6개. 그림·현금·경제 값을 주입하지 않고 공개 UI로 배치했습니다.','small'),Spacer(1,12)])
    content.extend(markdown(root/name))
AuditDoc().multiBuild(content)
reader=PdfReader(pdf);text='\n'.join(page.extract_text() or '' for page in reader.pages)
if not text.strip() or '\ufffd' in text:raise SystemExit('PDF 한글 추출 검증 실패')
poppler=next((root/'tmp/pdfs/poppler').rglob('pdftoppm.exe'))
subprocess.run([str(poppler),'-r','95','-png',str(pdf),str(rendered/'page')],capture_output=True,check=True)
pages=sorted(file for file in rendered.glob('page-*.png') if int(file.stem.split('-')[-1])<=len(reader.pages));assert len(pages)==len(reader.pages)
contacts=[];font=ImageFont.truetype('C:/Windows/Fonts/malgun.ttf',13)
for start in range(0,len(pages),12):
    sheet=PILImage.new('RGB',(1104,2096),'#d5dfe2');draw=ImageDraw.Draw(sheet)
    for local,file in enumerate(pages[start:start+12]):
        image=PILImage.open(file).convert('RGB');image.thumbnail((350,495));x=local%3*368+9;y=local//3*524+24
        sheet.paste(image,(x,y));draw.text((x,y-20),f'개선 검토 p{start+local+1}',font=font,fill='#203542')
    target=rendered/f'contact-{start//12+1:02}.jpg';sheet.save(target,quality=92);contacts.append(str(target))
report={'pdf':str(pdf),'pages':len(reader.pages),'sha256':hashlib.sha256(pdf.read_bytes()).hexdigest(),'chapters':len(inputs),'sources':[name for _,name in inputs],'contacts':contacts,'textCharacters':len(text),'status':'RENDERED_PENDING_VISUAL_REVIEW'}
(root/('output/game/improvements-pdf-report.json' if resolved else 'output/game/audit-pdf-report.json')).write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'pages':report['pages'],'chapters':report['chapters'],'sha256':report['sha256'],'contacts':len(contacts)},ensure_ascii=False))
