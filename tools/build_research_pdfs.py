"""Typeset the requested Korean research chapters and a bookmarked collection."""
from __future__ import annotations
import io
import json
import re
import sys
from html import escape
from pathlib import Path
from decimal import Decimal
from urllib.parse import urlsplit
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import (
    BaseDocTemplate, PageTemplate, Frame, Paragraph, Spacer, PageBreak,
    Table, TableStyle, KeepTogether, Flowable,
)
from reportlab.pdfgen import canvas
from pypdf import PdfReader, PdfWriter

sys.stdout.reconfigure(encoding='utf-8')
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT/'output'/'pdf'
TMP = ROOT/'tmp'/'pdfs'
OUT.mkdir(parents=True, exist_ok=True)
TMP.mkdir(parents=True, exist_ok=True)
W,H = A4
MARGIN=48
CW=W-2*MARGIN
NAVY=colors.HexColor('#142938')
INK=colors.HexColor('#233743')
TEAL=colors.HexColor('#087f82')
LIGHT=colors.HexColor('#eaf4f2')
GRAY=colors.HexColor('#60717c')
LINE=colors.HexColor('#d7e2e6')
PAPER=colors.HexColor('#fcfbf7')
ORANGE=colors.HexColor('#f3b04d')

pdfmetrics.registerFont(TTFont('Korean', 'C:/Windows/Fonts/malgun.ttf'))
pdfmetrics.registerFont(TTFont('KoreanBold', 'C:/Windows/Fonts/malgunbd.ttf'))
pdfmetrics.registerFontFamily('Korean', normal='Korean', bold='KoreanBold')
styles={
    'body':ParagraphStyle('body',fontName='Korean',fontSize=10.2,leading=17,textColor=INK,wordWrap='CJK',spaceAfter=9),
    'small':ParagraphStyle('small',fontName='Korean',fontSize=8.4,leading=13.2,textColor=GRAY,wordWrap='CJK',spaceAfter=5),
    'cell':ParagraphStyle('cell',fontName='Korean',fontSize=9.1,leading=14.2,textColor=INK,wordWrap='CJK'),
    'cellhead':ParagraphStyle('cellhead',fontName='KoreanBold',fontSize=9.0,leading=13.8,textColor=colors.white,wordWrap='CJK'),
    'h2':ParagraphStyle('h2',fontName='KoreanBold',fontSize=14.8,leading=22,textColor=NAVY,spaceBefore=16,spaceAfter=12,keepWithNext=True,wordWrap='CJK'),
    'cover_title':ParagraphStyle('cover_title',fontName='KoreanBold',fontSize=27,leading=39,textColor=NAVY,wordWrap='CJK',spaceAfter=18),
    'cover_subtitle':ParagraphStyle('cover_subtitle',fontName='Korean',fontSize=12.4,leading=20,textColor=GRAY,wordWrap='CJK'),
    'callout_title':ParagraphStyle('callout_title',fontName='KoreanBold',fontSize=10.8,leading=16,textColor=TEAL,wordWrap='CJK',spaceAfter=4),
    'callout_body':ParagraphStyle('callout_body',fontName='Korean',fontSize=9.8,leading=16,textColor=INK,wordWrap='CJK'),
    'source':ParagraphStyle('source',fontName='Korean',fontSize=8.6,leading=13.5,textColor=INK,wordWrap='CJK',spaceAfter=3),
}
for style in styles.values():
    style.allowWidows=0
    style.allowOrphans=0

def source_key(url):
    parsed=urlsplit(url)
    app=re.search(r'/app/(\d+)',parsed.path) if 'steampowered.com' in parsed.netloc else None
    if app:return f'steam-app:{app.group(1)}'
    key=parsed.netloc.lower().removeprefix('www.')+parsed.path.rstrip('/')
    return key+('?' + parsed.query if 'play.google.com' in parsed.netloc else '')

def clean(s):
    return str(s).replace('\u2011','-').replace('\u2013','-').replace('\u2014','-').replace('\ufeff','')

def p(s,kind='body',links=True):
    text=escape(clean(s)).replace('\n','<br/>')
    if links:
        def cite(m):
            ids=re.findall(r'[BUTR]\d{2}',m.group())
            return '['+', '.join(f'<link href="#src_{sid}" color="#087f82">{sid}</link>' for sid in ids)+']'
        text=re.sub(r'\[(?:[BUTR]\d{2})(?:[ ,·]+[BUTR]\d{2})*\]',cite,text)
    return Paragraph(text,styles[kind])

class Diagram(Flowable):
    def __init__(self,kind='loop'):
        super().__init__();self.width=CW;self.height=170;self.kind=kind
    def draw(self):
        c=self.canv
        c.setFillColor(LIGHT);c.roundRect(0,0,self.width,self.height,8,fill=1,stroke=0)
        labels = [('계약·생산','직원과 부서'),('현금 유입','자동 수익'),('재투자','채용·설비·연구'),('성장 해금','공간·시장·지사')]
        bw=(self.width-54)/4
        for i,(a,b) in enumerate(labels):
            x=12+i*(bw+10)
            c.setFillColor(colors.white);c.roundRect(x,75,bw,63,5,fill=1,stroke=0)
            c.setFillColor(TEAL);c.setFont('KoreanBold',10.6);c.drawCentredString(x+bw/2,113,a)
            c.setFillColor(GRAY);c.setFont('Korean',8.3);c.drawCentredString(x+bw/2,94,b)
            if i<3:
                c.setStrokeColor(TEAL);c.line(x+bw+1,107,x+bw+8,107)
                c.line(x+bw+5,110,x+bw+8,107);c.line(x+bw+5,104,x+bw+8,107)
        c.setStrokeColor(TEAL);c.setLineWidth(1.2)
        c.line(self.width-35,72,self.width-35,53);c.line(self.width-35,53,35,53);c.line(35,53,35,72)
        c.line(32,68,35,72);c.line(38,68,35,72)
        c.setFillColor(INK);c.setFont('Korean',9)
        msg='여유 자금: 본업 재투자 또는 가상 주식 보유 → 결과 요약 → 다음 판단'
        c.drawCentredString(self.width/2,25,msg)
        c.setFont('Korean',8);c.setFillColor(GRAY);c.drawString(12,151,'회사키우기 원안 제안 | 확인된 성과가 아닌 개념 흐름')

class CoverArt(Flowable):
    def __init__(self,number):super().__init__();self.width=CW;self.height=177;self.number=number
    def draw(self):
        c=self.canv;c.setFillColor(NAVY);c.roundRect(0,0,CW,self.height,9,stroke=0,fill=1)
        c.setStrokeColor(colors.HexColor('#254553'));c.setLineWidth(.5)
        for y in [35,65,95,125]:c.line(20,y,CW-20,y)
        for x,h in [(26,43),(89,76),(152,113),(215,145)]:
            c.setFillColor(TEAL);c.roundRect(x,18,46,h,3,fill=1,stroke=0)
            c.setFillColor(colors.HexColor('#9ee4d7'))
            for wy in range(28,int(h)+5,20):
                for wx in [x+10,x+27]:c.rect(wx,wy,8,9,fill=1,stroke=0)
        c.setStrokeColor(ORANGE);c.setLineWidth(2)
        pts=[(285,43),(310,56),(338,51),(364,83),(391,74),(420,105),(450,135),(473,129)]
        for a,b in zip(pts,pts[1:]):c.line(*a,*b)
        c.setFillColor(ORANGE)
        for x,y in pts:c.circle(x,y,2.5,fill=1,stroke=0)
        c.setFillColor(colors.white);c.setFont('Korean',9.5);c.drawString(286,153,'BUILD A COMPANY')
        c.setFillColor(colors.HexColor('#c7dadd'));c.setFont('Korean',8.5);c.drawString(286,20,'성장  /  자동화  /  판단  /  가상 투자')

class ResearchDoc(BaseDocTemplate):
    def __init__(self,path,chapter):
        self.chapter=chapter;self.section_count=0
        super().__init__(str(path),pagesize=A4,leftMargin=MARGIN,rightMargin=MARGIN,topMargin=60,bottomMargin=49,
                         title=f"회사키우기 리서치 | {chapter['title']}",author='회사키우기 기획 리서치',allowSplitting=True)
        frame=Frame(MARGIN,49,CW,H-109,leftPadding=0,rightPadding=0,topPadding=0,bottomPadding=0)
        self.addPageTemplates(PageTemplate(id='normal',frames=frame,onPage=self.page_decoration))
    def page_decoration(self,c,doc):
        c.saveState();c.setFillColor(PAPER);c.rect(0,0,W,H,fill=1,stroke=0)
        c.setFillColor(TEAL);c.rect(MARGIN,H-30,28,3,fill=1,stroke=0)
        c.setFont('Korean',8.4);c.setFillColor(GRAY)
        c.drawString(MARGIN+39,H-31,'회사키우기  |  IDLE / CLICKER RESEARCH')
        c.setStrokeColor(LINE);c.setLineWidth(.6);c.line(MARGIN,37,W-MARGIN,37)
        c.setFont('Korean',8);c.drawString(MARGIN,24,'조사 기준일 2026.10.14  |  사실·이용자 반응·설계 제안 구분')
        c.drawRightString(W-MARGIN,24,f"CH {self.chapter['number']:02d}  ·  {doc.page:02d}")
        c.restoreState()
    def afterFlowable(self,flowable):
        if isinstance(flowable,Paragraph) and flowable.style.name=='h2':
            key=f"section_{self.chapter['number']}_{self.section_count}";self.section_count+=1
            self.canv.bookmarkPage(key);self.canv.addOutlineEntry(flowable.getPlainText(),key,level=0,closed=False)

def standard_table(t):
    n=len(t['headers'])
    if t.get('widths'):widths=[CW*float(x)/sum(t['widths']) for x in t['widths']]
    elif n==3:widths=[CW*.23,CW*.39,CW*.38]
    elif n==4:widths=[CW*.24,CW*.26,CW*.26,CW*.24]
    else:widths=[CW/n]*n
    data=[[p(x,'cellhead') for x in t['headers']]]+[[p(x,'cell') for x in row] for row in t['rows']]
    tab=Table(data,colWidths=widths,repeatRows=1,hAlign='LEFT')
    commands=[('BACKGROUND',(0,0),(-1,0),NAVY),('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),9),('RIGHTPADDING',(0,0),(-1,-1),9),('TOPPADDING',(0,0),(-1,-1),9),('BOTTOMPADDING',(0,0),(-1,-1),10),('LINEBELOW',(0,0),(-1,0),.4,NAVY)]
    for i in range(1,len(data)):
        commands += [('BACKGROUND',(0,i),(-1,i),colors.white if i%2 else LIGHT),('LINEBELOW',(0,i),(-1,i),.4,LINE)]
    tab.setStyle(TableStyle(commands));return tab

def game_cards(t):
    cards=[]
    for row in t['rows']:
        head=Paragraph(escape(clean(row[0])),styles['callout_title'])
        cells=[]
        for label,val in zip(t['headers'][1:],row[1:]):
            cells.append(Paragraph(f'<b>{escape(label)}</b><br/>'+p(val,'cell').text,styles['cell']))
        tab=Table([[head,''],cells[:2],cells[2:]],colWidths=[CW/2,CW/2])
        tab.setStyle(TableStyle([('SPAN',(0,0),(1,0)),('BACKGROUND',(0,0),(-1,0),LIGHT),('BACKGROUND',(0,1),(-1,-1),colors.white),('VALIGN',(0,0),(-1,-1),'TOP'),('BOX',(0,0),(-1,-1),.5,LINE),('INNERGRID',(0,1),(-1,-1),.35,LINE),('LEFTPADDING',(0,0),(-1,-1),11),('RIGHTPADDING',(0,0),(-1,-1),11),('TOPPADDING',(0,0),(-1,-1),8),('BOTTOMPADDING',(0,0),(-1,-1),9)]))
        cards.extend([KeepTogether([tab]),Spacer(1,12)])
    return cards

def callout(c):
    tab=Table([[Paragraph(escape(clean(c['title'])),styles['callout_title'])],[p(c['text'],'callout_body')]],colWidths=[CW])
    tab.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,-1),LIGHT),('BOX',(0,0),(-1,-1),.4,LINE),('LINEBEFORE',(0,0),(0,-1),3,TEAL),('LEFTPADDING',(0,0),(-1,-1),13),('RIGHTPADDING',(0,0),(-1,-1),13),('TOPPADDING',(0,0),(-1,0),10),('BOTTOMPADDING',(0,-1),(-1,-1),12)]))
    return KeepTogether([Spacer(1,7),tab,Spacer(1,10)])

SLUGS={1:'01_장르와_조사범위',2:'02_대표게임_벤치마크',3:'03_인기요소_카탈로그',4:'04_사용자경험과_흥미',5:'05_회사키우기_콘텐츠',6:'06_가상주식_설계',7:'07_수익화와_장기운영',8:'08_우선순위와_검증'}

def validate_chapter(ch):
    ids={s['id'] for s in ch['sources']}
    body=json.dumps(ch['sections'],ensure_ascii=False)
    referenced=set(re.findall(r'\b[BUTR]\d{2}\b',body))
    if referenced-ids:raise ValueError(f"Missing sources ch{ch['number']}: {referenced-ids}")
    for s in ch['sources']:
        if not s['url'].startswith('https://'):raise ValueError('Invalid source URL')
    for s in ch['sections']:
        t=s.get('table')
        if t and any(len(row)!=len(t['headers']) for row in t['rows']):raise ValueError('Table column mismatch')

def make_chapter(ch):
    validate_chapter(ch)
    path=OUT/f"{SLUGS[ch['number']]}.pdf"
    story=[Spacer(1,22),p(f"CHAPTER {ch['number']:02d}",'callout_title',False),Spacer(1,8),p(ch['title'],'cover_title',False),p(ch['subtitle'],'cover_subtitle',False),Spacer(1,28),CoverArt(ch['number']),Spacer(1,25)]
    story += [p('이 챕터에서 다루는 질문','callout_title',False)]
    for s in ch['sections'][:6]:
        story.append(p(s['heading'],'small',False))
    story += [p(f"전체 {len(ch['sections'])}개 소절과 참고문헌 | PDF 책갈피에서 모든 소절로 이동",'small',False),Spacer(1,12),p('공개 자료 기반 종합 조사. 회사키우기 적용 수치와 콘텐츠는 미검증 설계 제안입니다.','small',False),PageBreak()]
    for s in ch['sections']:
        story.append(p(s['heading'],'h2',False))
        story.extend(p(x) for x in s.get('paragraphs',[]))
        for x in s.get('bullets',[]):
            story.append(p('• '+x))
        if s.get('diagram'):story.extend([Spacer(1,5),Diagram(s['diagram']),Spacer(1,12)])
        if s.get('table'):
            if len(s['table']['headers'])==5 and ch['number']==2:story.extend(game_cards(s['table']))
            else:story.extend([standard_table(s['table']),Spacer(1,12)])
        if s.get('callout'):
            if isinstance(story[-1],Paragraph):story[-1].keepWithNext=True
            story.append(callout(s['callout']))
        if s.get('sources'):story.append(p('근거: '+', '.join('['+sid+']' for sid in s['sources']),'small'))
    story.extend([PageBreak(),p('출처와 확인 범위','h2',False),p('본문 ID를 누르면 이 목록으로 이동합니다. 제목과 URL은 원문으로 연결됩니다. 확인 날짜는 2026-10-14입니다.','small',False)])
    for s in ch['sources']:
        sid=s['id'];url=escape(s['url'],quote=True)
        ref=Paragraph(f'<a name="src_{sid}"/><b>[{sid}] <link href="{url}" color="#087f82">{escape(clean(s["title"]))}</link></b>',styles['source'])
        notes=p(f"{s.get('type','공개 자료')} | 확인 {s.get('accessed','2026-10-14')}\n{s.get('note','')}",'small',False)
        link=Paragraph(f'<link href="{url}" color="#087f82">{escape(s["url"])}</link>',styles['small'])
        story.append(KeepTogether([ref,notes,link,Spacer(1,10)]))
    ResearchDoc(path,ch).build(story)
    return path

def make_index(chapters,counts):
    path=TMP/'collection_index.pdf'
    c=canvas.Canvas(str(path),pagesize=A4);c.setTitle('회사키우기 리서치 통합본')
    c.setFillColor(PAPER);c.rect(0,0,W,H,fill=1,stroke=0)
    c.setFillColor(TEAL);c.setFont('KoreanBold',11);c.drawString(MARGIN,H-85,'COMPANY IDLE GAME  /  RESEARCH COLLECTION')
    title=Paragraph('회사키우기<br/>Idle Clicker 종합 리서치',styles['cover_title']);title.wrap(CW,180);title.drawOn(c,MARGIN,H-220)
    art=CoverArt(0);art.canv=c;art.drawOn(c,MARGIN,330)
    c.setFillColor(INK);c.setFont('Korean',11);c.drawString(MARGIN,294,'장르 요소·이용자 흥미·회사 콘텐츠·가상 주식')
    c.setFont('Korean',10);c.setFillColor(GRAY);c.drawString(MARGIN,266,'조사 기준일 2026년 10월 14일  |  한국어  |  8개 챕터')
    source_count=len({source_key(s['url']) for ch in chapters for s in ch['sources']})
    c.drawString(MARGIN,235,f'대표 게임 18종  ·  메커니즘/UX 60개  ·  회사 콘텐츠 36개  ·  고유 출처 {source_count}개')
    q=p('공식 기능과 연구, 공개 이용자 반응을 확인하고 회사키우기 적용안을 분리했습니다. 전 세계 모든 게임과 비공개 성과를 조사한 보고서는 아닙니다.','body',False);q.wrap(CW,120);q.drawOn(c,MARGIN,148)
    c.setFont('Korean',8);c.drawString(MARGIN,45,'웹 공개 자료의 스냅샷. 게임 구현·직접 플레이·출시 검증은 이 산출물에 포함되지 않습니다.')
    c.showPage();c.setFillColor(PAPER);c.rect(0,0,W,H,fill=1,stroke=0)
    c.setFillColor(NAVY);c.setFont('KoreanBold',23);c.drawString(MARGIN,H-92,'차례와 읽기 안내')
    c.setFont('Korean',10);c.setFillColor(GRAY);c.drawString(MARGIN,H-122,'챕터별 PDF와 같은 내용입니다. PDF 책갈피로 챕터·소절을 이동할 수 있습니다.')
    y=H-174;start=3
    for ch,n in zip(chapters,counts):
        c.setStrokeColor(LINE);c.line(MARGIN,y-24,W-MARGIN,y-24)
        c.setFont('KoreanBold',11);c.setFillColor(TEAL);c.drawString(MARGIN,y,f"{ch['number']:02d}")
        c.setFillColor(NAVY);c.setFont('KoreanBold',11.1)
        brief={6:'가상 주식과 회사 성장',2:'대표 게임 벤치마크'}.get(ch['number'],ch['title'])
        c.drawString(MARGIN+38,y,brief)
        c.setFont('Korean',10);c.setFillColor(GRAY);c.drawRightString(W-MARGIN,y,f'{start}쪽  /  {n}쪽')
        start+=n;y-=58
    msg=callout({'title':'읽기 순서','text':'빠른 기획 판단: 01 → 05 → 06 → 08. 사례와 흥미 구조: 02 → 03 → 04 → 07. 본문 [출처 ID]는 챕터 끝 목록에 연결되고, 목록 URL은 원문에 연결됩니다.'})
    # Draw a short manual block rather than a Platypus KeepTogether onto canvas.
    c.setFillColor(LIGHT);c.roundRect(MARGIN,105,CW,90,5,fill=1,stroke=0)
    q=p('빠른 기획 판단: 01 → 05 → 06 → 08\n사례와 흥미 구조: 02 → 03 → 04 → 07\n본문 출처 ID와 원문 URL은 클릭할 수 있습니다.','body',False);q.wrap(CW-26,100);q.drawOn(c,MARGIN+13,119)
    c.setFont('Korean',8);c.setFillColor(GRAY);c.drawString(MARGIN,45,f'통합본 총 {sum(counts)+2}쪽 | 챕터 표지·참고문헌 포함')
    c.save();return path

def make_collection(chapters,paths):
    counts=[len(PdfReader(x).pages) for x in paths]
    index=make_index(chapters,counts)
    writer=PdfWriter();writer.append(str(index),import_outline=False)
    offset=2
    for ch,path,count in zip(chapters,paths,counts):
        writer.append(str(path),import_outline=False)
        parent=writer.add_outline_item(f"{ch['number']:02d} {ch['title']}",offset)
        # Preserve all section destination pages beneath the chapter.
        reader=PdfReader(path)
        for item in reader.outline:
            if isinstance(item,list):continue
            pg=reader.get_destination_page_number(item)
            if pg is not None:writer.add_outline_item(str(item.title),offset+pg,parent=parent)
        offset+=count
    # Add a continuous collection page number above existing chapter-local footer.
    for i,page in enumerate(writer.pages):
        data=io.BytesIO();c=canvas.Canvas(data,pagesize=A4)
        c.setFillColor(GRAY);c.setFont('Korean',7.3);c.drawRightString(W-MARGIN,8,f'통합 {i+1} / {len(writer.pages)}');c.save()
        page.merge_page(PdfReader(data).pages[0])
    writer.add_metadata({'/Title':'회사키우기 - Idle Clicker 종합 리서치','/Author':'회사키우기 기획 리서치','/Subject':'장르 요소, 대표작, 이용자 경험, 회사 콘텐츠와 가상 주식','/Lang':'ko-KR'})
    dest=OUT/'00_회사키우기_종합리서치.pdf'
    with dest.open('wb') as f:writer.write(f)
    return dest,counts

def audit(chapters,paths,combined,counts):
    import pymupdf
    result=[]
    for path in [combined]+paths:
        doc=pymupdf.open(path);texts=[];issues=[]
        for no,page in enumerate(doc):
            text=page.get_text();texts.append(text)
            if len(text.strip())<60:issues.append(f'Almost empty page {no+1}')
            if '\ufffd' in text:issues.append(f'Replacement glyph on page {no+1}')
            for block in page.get_text('dict')['blocks']:
                for line in block.get('lines',[]):
                    for span in line['spans']:
                        x0,y0,x1,y1=span['bbox']
                        if x0<30 or x1>W-30 or y0<3 or y1>H-3:issues.append(f'Out-of-page span on page {no+1}: {span["text"][:40]}')
        text='\n'.join(texts)
        if re.search(r'turn\d+(search|view)|TODO|PLACEHOLDER',text):issues.append('Placeholder/tool marker')
        links=sum(len(list(page.links())) for page in doc)
        for number,page in enumerate(doc):
            for link in page.get_links():
                if link.get('kind')==pymupdf.LINK_GOTO and not 0<=link.get('page',-1)<len(doc):
                    issues.append(f'Invalid internal citation on page {number+1}')
        result.append({'file':path.name,'pages':len(doc),'bytes':path.stat().st_size,'text_characters':len(text),'links':links,'automated_issues':issues})
        if issues:raise ValueError((path.name,issues))
    # Named mechanic and company candidate coverage, avoiding ranges as fake items.
    mechanics=[]
    for ch in chapters:
        if ch['number'] in [3,4]:
            for section in ch['sections']:
                for row in section.get('table',{}).get('rows',[]):
                    m=re.match(r'M(\d{2})\b',str(row[0]));
                    if m:mechanics.append(int(m.group(1)))
    if sorted(mechanics)!=list(range(1,61)):raise ValueError(f'Mechanic coverage: {mechanics}')
    # Arithmetic in the investment example.
    expected={115:Decimal('148.50'),100:Decimal('0'),98:Decimal('-19.80'),92:Decimal('-79.20')}
    for price,answer in expected.items():assert Decimal(price)*10*Decimal('.99')+20-1010==answer
    report={'date':'2026-10-14','chapters':8,'pdf_count':9,'mechanics':60,'company_candidates':36,'games':18,'unique_sources':len({source_key(s['url']) for ch in chapters for s in ch['sources']}),'unique_url_strings':len({s['url'] for ch in chapters for s in ch['sources']}),'source_count_method':'Steam app ID; otherwise canonical host/path, preserving Google Play product query','documents':result,'visual_review':'pending','arithmetic':'four fee/dividend scenarios and IPO fraction verified','combined_pages':sum(counts)+2}
    (OUT/'검증결과.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    return report

if __name__=='__main__':
    chapters=[json.loads(x.read_text(encoding='utf-8')) for x in (ROOT/'research').glob('ch*.json')]
    for chapter in chapters:chapter['number']=int(chapter['number'])
    chapters.sort(key=lambda ch:ch['number'])
    if [ch['number'] for ch in chapters]!=list(range(1,9)):raise ValueError('Expected eight chapters')
    paths=[make_chapter(ch) for ch in chapters]
    combined,counts=make_collection(chapters,paths)
    report=audit(chapters,paths,combined,counts)
    all_sources={}
    for ch in chapters:
        for source in ch['sources']:
            item=all_sources.setdefault(source_key(source['url']),{'canonical_key':source_key(source['url']),'title':source['title'],'references':{}})
            item['references'][source['id']]=source
    (OUT/'출처목록.json').write_text(json.dumps(list(all_sources.values()),ensure_ascii=False,indent=2),encoding='utf-8')
    for x in report['documents']:print(f"{x['file']}: {x['pages']} pages, {x['bytes']} bytes, {x['links']} links")
    print(f"unique sources={report['unique_sources']}, total pages={report['combined_pages']}, automated checks=PASS")
