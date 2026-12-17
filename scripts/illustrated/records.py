"""Independent state, party and opposition records for the illustrated books."""
from .spreads import PHB, GM, SRD, URL, GUIDE

READING = [
    ("How to use custom resources", "lesson-a-custom-resource-needs-a-real-procedure"),
    ("What consequences are", "agree-consequences-as-part-of-the-working"),
    ("Scaling and Strain", "push-the-limits"),
]


def companion(p):
    p.start("Brin carries the line","BESTIARY    /    A COMPANION IN PLAY")
    l,r,c,w=p.left,p.mid,p.col,p.width
    p.paragraph(l,144,w,"Brin, a ferry hound, comes ashore only with the ferrymaster. He can also be the village’s messenger and an NPC. Choose a full character or a Bestiary build for an NPC. Record identity, roles and operation separately.")
    p.title(l,216,"At Council",width=c)
    y=p.paragraph(l,241,c,"The group agrees that the ferrymaster’s player directs Brin. He carries a guide line towards someone he can see. He uses his own movement, Main Intent and any eligible reaction. Calm deck? Just cross it. In a storm he may need a nearer landing.")
    p.paragraph(l,y+11,c,"Brin strains a paw. He cannot jump until it is bound. His current Vitality, resources and this consequence belong to him. A second hound using the very same template can still jump.")
    p.art("tools",(r,186,c,249))
    p.rule(l,454,p.right,p.gold)
    p.title(l,491,"On the character sheet")
    p.paragraph(l,517,w,"In edit mode open Character foundation, then Companions. Choose Add companion. Search or filter the Bestiary, check the source and version, name the individual, add it to the draft and save. Use the same path for a vehicle.")
    p.paragraph(l,582,w,"On the saved sheet choose Companions, select the individual and open its play sheet in a new tab. Export the character PDF for accompanying pages you may access. A public template grants no access to the private copy. Adding a tag grants neither control nor a place in the party.")
    p.link(p.small(l,669,"BROWSE THE BESTIARY   /   SWORDWEAVE.QUEST/MONSTERS",9),URL+"/monsters")


def vehicle(p):
    p.start("Who steers the skiff?","VEHICLES    /    AUTHORITY AND CONSEQUENCES")
    l,r,c,w=p.left,p.mid,p.col,p.width
    p.paragraph(l,144,w,"The Reed Skiff has space for one pilot, two passengers and cargo up to 20 Load. A pilot normally spends their own Main Intent to steer through the sluice. When uncertain, use the pilot’s relevant roll and PB.")
    p.table(l,199,[97,w-97],[
        ("Operation","Whose action and roll?"),
        ("Crewed","The pilot steers. The skiff has no separate intent."),
        ("Independent","An autonomous courier takes its own route with its own roll and PB."),
        ("Mixed","A float can ring by its own reaction. The pilot still handles steering."),
    ],32)
    p.title(l,361,"Write the trigger",width=c)
    p.title(r,361,"Keep growth individual",width=c)
    y=p.paragraph(l,386,c,"In the mixed version the float rings when water reaches the rail. If a roll is needed, use the skiff’s declared roll and PB. The sensor cannot choose a route. A passenger may catch a line with sufficient reach, a real trigger and an available reaction.")
    p.paragraph(l,y+10,c,"A collision damages the rudder. Mark the skiff’s actual loss and suspend steering until it is braced or repaired. Judge any risk to passengers separately. A snapped pin may cost time at a landing and a suitable replacement.")
    y=p.paragraph(r,386,c,"No mandatory levels apply to vehicles or companions. Review which copy changes and whether to adopt a different version. Check access, outstanding consequences, existing drawback credits, equipment and available BU.")
    p.paragraph(r,y+10,c,"Revising the shared template leaves pinned copies on their adopted version. Raising base BU can change the fundamental statistics. Agree that separately. Never silently refill current Vitality.")
    p.note(630,"A threshold worth checking","At 100 base BU the baseline is PB +3, six attribute points and 50 maximum Vitality. At 101 it is PB +4, seven points and 51 maximum Vitality. A new item by itself changes Item BU.")


def encounter(p):
    p.start("Count the convoy once","ENCOUNTER COMPARISON    /    BOTH SIDES")
    l,r,c,w=p.left,p.mid,p.col,p.width
    p.paragraph(l,144,w,"Use chosen base budgets. Count each participating copy and each piece of equipment once per side. Omit anyone left at home. External BU changes encounter accounting only. Any shared allowance is optional.")
    p.equation(l,204,"Primary base BU + External BU = side total",w,16.9)
    p.table(l,226,[w-227,107,120],[
        ("Contribution","Party","Opposition"),
        ("Primary base BU","127","150 + 150"),
        ("Item BU, including gear on other copies","34","6 + 6"),
        ("Companion BU","75 + 50","50"),
        ("Vehicle BU","100","0"),
        ("Other agreed BU","0","0"),
        ("External BU","259","62"),
        ("Combined BU","386","362"),
        ("Independent actors","3","3"),
    ],24.3,strong=(6,7))
    p.title(l,482,"The traveller",width=c)
    p.title(r,482,"The two wardens",width=c)
    p.paragraph(l,507,c,"At level 10 the traveller brings two independent companions. One doubles as a mount. The shared skiff is crewed. Even if another pilot boards, keep one skiff and one set of its gear.")
    p.paragraph(r,507,c,"The wardens share a template but act separately. Their one independent companion also appears on the roster. A link to that individual adds no second contribution.")
    p.note(596,"Read the comparison","Opposition minus party gives 362 − 386 = −24. Opposition divided by party gives 362 / 386, about 0.94. With only equipment, External BU equals the old Item BU. Leave unknowns open and never divide by zero. Consider terrain, objectives and concentrated attacks before judging danger.")


def resources(p):
    p.start("Optional rule · Custom resources","COST    /    DECIDE IF A COUNTER HELPS",size=23)
    l,r,c,w=p.left,p.mid,p.col,p.width
    p.paragraph(l,149,w,"SwordWeave does not recommend or encourage extra resource pools by default.")
    p.text(l,175,"Do not use these counters as spell slots.",12.7,"BodyBold",p.teal)
    p.paragraph(l,200,w,"Start with what you want to do and agree the consequences of the attempt. Track a resource only when it represents something specific to your character, item or setting. Spending a point does not automatically settle the consequences of a larger attempt.")
    p.rule(l,260,p.right,p.gold)
    p.art("artificer-cutout",(l,268,c,225))
    p.title(r,303,"A wax seal at the gate",width=c)
    y=p.paragraph(r,328,c,"Spend a prepared seal to close one door. The seal can be the whole Cost. The table need not add a second consequence. Sealing the entire hall reopens the discussion about scale.")
    p.paragraph(r,y+11,c,"Agree how seals are made, the maximum if any, when one is spent and how to replace it. A counter cannot grant permission. BU can buy the reusable rule. The current stock is separate.")
    p.title(l,532,"When the fiction is enough")
    p.paragraph(l,557,w,"A bell that must cool in running water already has a recovery condition. A pool may add no useful choice. Keep rest limits and charges optional. Review restrictions that shaped the price before revising them. A rest never refills every counter automatically.")
    p.rule(l,624,p.right,p.line)
    p.small(l,644,"OPEN THE PLAYER’S HANDBOOK",8.6)
    for (name,slug),offset in zip(READING,(0,180,326)):
        rect=p.text(l+offset,673,name,11.6,"BodyBold",p.teal)
        p.rule(rect[0],678,rect[2],p.teal)
        p.link(rect,GUIDE+slug)


def shared(p):
    p.start("One pouch, two uses","PERSONAL RECORD    /    PLAY COPY")
    l,r,c,w=p.left,p.mid,p.col,p.width
    p.paragraph(l,144,w,"A traveller’s ward and repair actions both draw on one pouch. Record one shared resource. Link both abilities. Each of two separate lanterns, however, can carry its own charge.")
    p.table(l,198,[105,w-105],[
        ("Record","Example entry"),
        ("Name","Prepared seals"),
        ("Current / max","2 of 3, after closing the door"),
        ("Gain and spend","Prepare with wax and a stamp. Break one seal when the ward takes hold."),
        ("Recovery","Spend ten quiet minutes at the workbench with fresh materials."),
        ("Source and links","Field pouch. Shared by Door Ward and Bind the Seam."),
    ],28)
    p.title(l,402,"Adjust once",width=c)
    p.title(r,402,"Own several die types",width=c)
    p.paragraph(l,427,c,"Give a counter a name and a current value. Add a limit, source, notes and links if useful. Correct it on the individual play sheet. Opening a linked ability spends nothing. If a link disappears, review it and keep the remaining stock.")
    p.paragraph(r,427,c,"Choose any owned, applicable die when declaring the attempt. A composition can pin a die. Selecting d8 there leaves your d6 purchase intact. Removing a reference may still leave another source of d6.")
    p.note(556,"Retrain between scenes","Agree changes. Check dependent workings, conditions, last sources and resulting BU before saving. Neither a mid-scene exchange nor a refund is guaranteed. Preserve ongoing consequences and the history of play.")
    p.link(p.text(l,672,"Read the Handbook’s retraining guidance",11.6,"BodyBold",p.teal),
           GUIDE+"rewrite-without-losing-the-history-of-play")


def worksheet(p):
    questions={
        PHB: ("Traveller’s record","Who crosses with me?",[
            ("Present at the crossing","Name, copy, control, reach and movement"),
            ("Declared action","Owned permissions, path, targets and ending"),
            ("Checks and hits","PB, attack count, damage per hit and exceptions"),
            ("Consequences","Scope, Cost, smaller option and any lasting change"),
            ("Optional resource","Current amount, limit, recovery and links"),
        ],"Before leaving","Check each companion’s position, remaining Vitality and unresolved consequences. Keep the first question for the next scene."),
        GM: ("Encounter worksheet","Who can act?",[
            ("Party","Primary base, equipment, companions, vehicles, other, actors"),
            ("Opposition","Primary base, equipment, companions, vehicles, other, actors"),
            ("Shared copies","Identity, version, operating requirements, roll and PB"),
            ("Comparison","Totals, difference, ratio, terrain, stakes and alternatives"),
            ("After the crossing","Vitality, consequences, promises, repairs and endings"),
        ],"A pacing check","Five rounds can be a useful reference. End when the outcome is clear, or carry play forward while choices still matter. Avoid adding rounds just to meet a target."),
        SRD: ("Definition worksheet","What does the source grant?",[
            ("Source","Version, identity, acquisition BU and prerequisites"),
            ("Role and operator","Trigger, controller, passengers, independent actions and PB"),
            ("Ordinary use","Scope, count, damage, defenses and specific exceptions"),
            ("Changed use","Agreed scale, alternative, stakes, duration and ending"),
            ("Persistent state","Individual consequences, resource links and recovery"),
        ],"Record a revision","Preserve pinned entries. Review any restriction that influenced the price. State what changes on the individual and what belongs on a new shared version."),
    }
    title,question,rows,foot,end=questions[p.slug]
    p.start(title,question.upper())
    l,w=p.left,p.width
    for i,(name,meaning) in enumerate(rows):
        y=154+91*i
        p.text(l,y,name,12.6,"BodyBold",p.teal)
        p.text(l+132,y,meaning,11.6,"Aubrey",p.ink,w-132)
        p.rule(l,y+32,p.right)
        p.rule(l,y+62,p.right)
    p.note(613,foot,end)
