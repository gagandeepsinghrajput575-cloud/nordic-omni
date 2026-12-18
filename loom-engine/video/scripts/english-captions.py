"""Build short English reading groups without changing the audited word boundaries."""
from pathlib import Path
import json
base=Path(__file__).resolve().parents[1]/'public'
words=json.loads((base/'timeline_words.json').read_text())['words']
# Hand paced through the opening. Keep the phrase fixed while highlighting its stressed word.
starts=[0,1,5,10,13,18,22,27,30,35,38,43,49,53,56,58,61,64,68,73,77,82,86,93,98,103,107,111,115,120]
# Semantic line breaks for the approved narration.
starts += [124, 127, 134, 141, 144, 148, 151, 157, 162, 168, 172, 176, 182, 187, 192, 197, 203, 207, 211, 215, 220, 224, 227, 231, 236, 239, 243, 249, 253, 257, 260, 264, 267, 271, 275, 280, 284, 288, 292, 296, 300, 304, 308, 313, 317, 321, 326, 330, 334, 338, 345, 348, 354, 358, 364, 369, 373, 377, 384, 390, 397, 402, 405, 408, 413, 418, 424, 429, 434, 437, 441, 445, 450, 454, 459, 464, 470, 474, 478, 483, 488, 493, 496, 499, 503, 506, 511, 515, 519, 523, 527, 530, 538, 543, 550, 554, 559, 562, 566, 570, 576, 581, 584, 588, 595, 602, 606, 613, 617, 621, 627, 634, 641, 645, 649, 653, 659, 664, 671, 677, 681, 687, 691, 696, 699, 704, 712, 716, 719, 724, 729, 733, 737, 743, 749, 752, 756, 760, 765, 769, 773, 776, 782, 786, 790, 795, 799, 803, 807, 813, 819, 822, 825, 829, 832, 837, 840, 844, 851, 858, 863, 868, 874, 879, 883, 888, 891, 897, 902, 905, 909, 914, 920, 927]
assert starts[-1]==len(words)
def stamp(t):
 ms=round(t*1000)
 return f'{ms//3600000:02d}:{ms//60000%60:02d}:{ms//1000%60:02d},{ms%1000:03d}'
cues=[];srt=''
for a,b in zip(starts,starts[1:]):
 t=words[a]['startSec'];u=min(words[b]['startSec'] if b<len(words) else 290.17,max(t+.78,words[b-1]['endSec']+.23))
 text=' '.join(w['word'] for w in words[a:b])
 cues.append(dict(start=t,end=round(u,3),text=text))
 srt+=f'{len(cues)}\n{stamp(t)} --> {stamp(u)}\n{text}\n\n'
(base/'english.json').write_text(json.dumps(cues,ensure_ascii=False,indent=2))
(base/'english.srt').write_text(srt)
