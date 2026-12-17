"""Worked procedures for the opening half of the new print reference."""
from .spreads import PHB, GM, SRD, URL, FOLIOS


def opening(p):
    p.start(p.opener, "THE TABLE REFERENCE    /    A SCENE IN TWELVE PAGES", dark=True, size=23 if p.slug == SRD else 27)
    l,r,c,w=p.left,p.mid,p.col,p.width
    lead={
        PHB: "The lock begins to close. Someone is still on the wrong side. You have river water, a ferryman’s trust and a handful of wax seals. Which will you use first?",
        GM: "The water is rising. The ferry hound is stranded on a step. A watcher guards the upper gate. Ask which problem the travellers act on first. Then tell them what will change while they do.",
        SRD: "Use the attacker’s current proficiency bonus (PB) for ordinary hit damage. Keep the attack check, the count of attacks and the result of a hit separate. Apply each source within its actual scope.",
    }[p.slug]
    p.paragraph(l,146,w,lead,face="BodyItalic" if p.slug!=SRD else "Aubrey", size=13.1,lead=17.6)
    p.art("watcher", (r,196,c,224))
    p.title(l,225,"The watcher moves",width=c)
    y=p.paragraph(l,252,c,"A Canal Watcher projects existing water at one visible target within Near. A clear path and its d8 output make Water Impact possible. Its attack check is d20 + 3 against DC.")
    p.equation(l,y+22,"PB +2     /     2d8",c,18)
    p.paragraph(l,y+48,c,"A hit deals two d8s of Magical Water damage. A 2 and a 3 give 5. Apply the target’s actual defenses. A miss deals no hit damage.")
    p.rule(l,442,p.right,p.gold)
    p.small(l,463,"GO TO THE RULING",9)
    for i,name in enumerate(FOLIOS[1:]):
        x=l if i<6 else r
        row=i%6
        y=493+row*32
        p.text(x,y,str(p.first+1+i),10.4,"Syne",p.gold)
        p.text(x+38,y,name,12.5,"Aubrey",p.ink,c-38)
        p.rule(x,y+10,x+c)
        p.link((x,y-14,x+c,y+9),p.first+1+i)
    p.link(p.text(r,654,"Return to the main contents",11.6,"BodyBold",p.teal),{PHB:4,GM:6,SRD:4}[p.slug])


def attacks(p):
    p.start("One hit, one damage roll","DAMAGE    /    BOTH SIDES")
    l,r,c,w=p.left,p.mid,p.col,p.width
    p.paragraph(l,143,w,"Choose an owned die that applies to this attack. On each ordinary damaging hit, roll a number of dice equal to your current PB, then apply explicit modifiers. Reaching this baseline adds no Strain.")
    p.table(l,194,[w-208,98,110],[
        ("Attacker","Current PB","Ordinary d6 hit"),
        ("Player level 4 / 5","+2 / +3","2d6 / 3d6"),
        ("Player level 8 / 9 / 10","+3 / +4 / +4","3d6 / 4d6 / 4d6"),
        ("Player level 12 / 13","+4 / +5","4d6 / 5d6"),
        ("Player level 16 / 17","+5 / +6","5d6 / 6d6"),
        ("Player level 20 / 21 / 30","+6 / +7 / +9","6d6 / 7d6 / 9d6"),
        ("Monster at 150 / 250 base BU","+4 / +5","4d6 / 5d6"),
    ],27)
    p.title(l,448,"Check first",width=c)
    p.title(r,448,"Separate the exception",width=c)
    p.paragraph(l,473,c,"A level 10 traveller rolls d20 + 7 to hit. With PB +4, d6 access and a separate +2 to damage, a hit deals 4d6 + 2. Add the +7 to the check only. If the +2 needs a braced tool, check that condition on the hit.")
    p.paragraph(r,473,c,"A rule dealing exactly 2 still deals 2. Preserve healing, protection, recurring ticks, costs and count dice as written. If a legacy die might be a bonus or a fixed output, read the source together before treating it as permission.")
    p.note(589,"When PB changes","Recalculate ordinary hits from the owned die type. Keep the original permission, costs and past rolls. Use the actual creature’s PB, including applicable adjustments. Personal level, rank and Vitality follow their usual rules. External BU changes none of them.")


def permissions(p):
    p.start("What does one purchase buy?","ACTION ECONOMY    /    CATALOGUE",size=24.6)
    l,r,c,w=p.left,p.mid,p.col,p.width
    p.paragraph(l,144,w,"These six permissions affect different parts of a round. Check the version on the sheet. Select a name to open the corresponding public Library entry.")
    p.table(l,188,[147,37,w-184],[
        ("Permission","BU","What changes"),
        ("Haste Vector","16","While active, one extra Main Intent each round."),
        ("Legendary Cadence I","18","One legendary action each round."),
        ("Legendary Cadence II","32","Two legendary actions each round."),
        ("Legendary Cadence III","45","Three legendary actions each round."),
        ("Multiattack","12","Two checks with the designated attack."),
        ("Scaling Multiattack","32","One count roll sets the number of attacks."),
    ],31,links=[URL+"/library/item/PRIMITIVE:"+str(i) for i in [189,394,395,396,23972,23973]])
    p.title(l,438,"When can I act?",width=c)
    p.title(r,438,"How many checks?",width=c)
    y=p.paragraph(l,462,c,"Core Action Multiplication (Haste Vector) gives another Main Intent while active. Declare both in Council. Place each on the track its dependencies require.")
    p.paragraph(l,y+9,c,"For Cadence, use the selected tier and refresh at Council. The creature’s entry must specify which actions qualify and when. A title like “warden” grants no extra action.")
    y=p.paragraph(r,462,c,"Both attack sequences fit inside one Main Intent. Resolve each attack separately with full ordinary damage on each hit. Both can scale damage. Only Scaling Multiattack can also scale the count.")
    p.paragraph(r,y+9,c,"Neither sequence buys an unrelated action. Check each source before repeating a special effect or combining extra permissions.")
    p.rule(l,637,p.right,p.gold)
    p.paragraph(l,660,w,"Ask before rolling which target each attack can reach, how the sequence can change targets and when anyone can intervene. Keep reactions and their actual triggers visible.",color=p.teal,face="BodyBold")


def sequence(p):
    p.start("Six checks at the gate","SCALING MULTIATTACK    /    WORKED EXAMPLE",dark=True)
    l,r,c,w=p.left,p.mid,p.col,p.width
    p.paragraph(l,144,w,"A guardian has d6 and d8 access. It declares 1d8 attacks with an eligible d8 attack at PB +4. The table agrees on a single target, the timing, possible exposure and terms for as many as eight checks.")
    p.equation(l,222,"Count once     /     1d8 shows 6",w,20)
    p.rule(l,243,p.right,p.gold)
    p.small(l,265,"SIX INDEPENDENT ATTACK CHECKS    /    ONE MAIN INTENT",8.6)
    step=w/6
    for i,hit in enumerate([True,False,True,True,False,True]):
        cx=l+(i+.5)*step
        p.text(cx,298,str(i+1),11,"Syne",p.muted,align=.5)
        p.lozenge(cx,335,33,color=p.gold if hit else p.line,fill=p.panel)
        if hit:
            for a in [-1,1]:
                for b in [-1,1]:
                    p.lozenge(cx+a*6,335+b*6,4.6,p.gold,p.gold)
        else:
            p.rule(cx-9,335,cx+9,p.muted,1.2)
        p.text(cx,383,"HIT" if hit else "MISS",9.6,"Syne",p.teal if hit else p.muted,align=.5)
        p.text(cx,407,"4d8" if hit else "0",14,"BodyBold",p.ink,align=.5)
    p.rule(l,426,p.right,p.gold)
    p.equation(l,464,"Four hits     /     4 × 4d8 = 16d8",w,20)
    p.paragraph(l,492,w,"Roll each hit separately and apply its defenses. The 16d8 total describes the four hits before defenses. All six hitting would give 24d8. No damage comes from either miss. A high count within the agreement adds no surprise Cost.")
    p.title(l,572,"Change the terms first",width=c)
    p.title(r,572,"Compare the fixed pair",width=c)
    p.paragraph(l,598,c,"Proposing 2d8 attacks or 6d8 per hit changes the pressure. Consider the scene, stakes, setting and Rule of Cool. A demanding sequence can warrant high Strain. No total sets its tier.")
    p.paragraph(r,598,c,"With Multiattack, check twice. One hit and one miss give 4d8 at PB +4. Two hits give 4d8 apiece. Scaling damage does not change those two checks. A count die is never rolled.")


def improvise(p):
    p.start("Invent a use for the river","IMPROVISATION    /    RANGE AND ACCESS")
    l,r,c,w=p.left,p.mid,p.col,p.width
    p.paragraph(l,144,w,"Mira owns Verb II, Water I and Near. She can reshape water that is already here. A child on a landing 20 ft away has dropped a ribbon into the current. Mira has never written a rescue action.")
    p.title(l,216,"At the landing",width=c)
    p.title(r,216,"What it costs",width=c)
    y=p.paragraph(l,241,c,"“I turn a curl of water under the ribbon and lift it onto the step. No impact. I let go when it lands.”",face="BodyItalic")
    p.paragraph(l,y+11,c,"There is time, a clear path and no resistance. The table agrees to a routine use with no roll or extra Cost. A bell sounds. The gate begins to shut.")
    p.paragraph(r,241,c,"Lifting two people before the gate drops is a different attempt. Agree who is in reach, how the surge travels and what success or failure changes. Mira could anchor herself and lose time, accept exposure, take a proportional Vitality Cost or guide one person to a lower step.")
    p.table(l,373,[91,w-139,48],[
        ("Reach","Example ruler","BU"),
        ("Touch","Self, contact or ordinary melee reach as applicable","0"),
        ("Close","About 10 ft","2"),
        ("Near","Up to 30 ft","4"),
        ("Far","Up to 60 ft","8"),
        ("Very Far","Up to 120 ft","12"),
        ("Extreme","Continuous beyond 120 ft to roughly three miles","24"),
    ],25.7)
    p.title(l,582,"Keep a common ruler")
    p.paragraph(l,607,w,"Use your setting’s units for reach, areas and movement together. Preserve meaningful differences in reach. Negotiate targets, shape, size, placement, duration and timing. A new behavior may need new permission. Buying Far with available BU at an agreed opportunity changes access. Paying the Cost of this attempt does not buy Far.")


def timing(p):
    p.start("What depends on what?","COUNCIL    /    A SHARED ROUND")
    l,r,c,w=p.left,p.mid,p.col,p.width
    p.paragraph(l,143,w,"Use Council and the three tracks in combat or a compressed scene where order matters. State intentions and visible constraints together. Complexity follows dependencies. A dramatic effect can still be simple.")
    p.table(l,206,[98,86,w-184],[
        ("Step","Complexity","At the gate"),
        ("Council","Declare","Name the rescue and the agreement."),
        ("Fast","0–1","A deckhand catches the trailing end."),
        ("Measured","2–3","Mira shapes a path as the current shifts."),
        ("Heavy","4+","The crew sets the load across several supports."),
    ],27)
    p.title(l,377,"Help and opposition",width=c)
    p.title(r,377,"Saves and interruptions",width=c)
    y=p.paragraph(l,400,c,"Say what help changes. A deckhand holds the line taut, bringing it within reach. If the change settles the question, use it. If two people pull for the same line, one Active Contest can settle possession.")
    p.paragraph(l,y+10,c,"If ringing a warning before a latch closes matters separately, resolve the timing clash first. Recheck what is possible afterwards. Losing timing need not erase a later action.")
    y=p.paragraph(r,400,c,"A PB +4 surge using d6 calls for a Physical save. Here the table agrees that success avoids it and failure deals 4d6. Another source might halve damage. Use its own terms. Record any condition and when it ends.")
    p.paragraph(r,y+10,c,"A hit alone never interrupts an action. Check what actually changed, including grip, location, sight, prerequisites and ongoing terms. Damage-triggered Vitality upkeep remains open.")
    p.note(632,"Before rolling","Either side can improvise and scale. Set scope, stakes, resolution, Cost, timing, outcome-dependent terms and how any lasting effects end. Offer a smaller attempt when the price is too high.")
