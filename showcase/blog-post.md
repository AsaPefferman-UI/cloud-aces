# Cloud Aces: a WW1 dogfighting game built around its clouds

<!-- topic: Side projects | read time: 3 min -->
<!-- intro (homepage and link previews): Crimson Skies was one of my favorite games growing up, and in college I got obsessed with rendering clouds. This is where the two meet. -->

![Two kills in a row in the S.E.5a.](../../asa-portfolio/dist/assets/gallery/cloud-aces-dogfight.mp4)

Crimson Skies was one of my favorite games growing up. Later, when I started getting into VFX in college, I got obsessed with rendering clouds. I tried all sorts of methods, from Vue to liquid sims with smoke and turbulence in 3ds Max.

Then I came across [Cloud Lab](https://cloud-lab-lovis.vercel.app/). It renders volumetric clouds in real time, in a browser tab. You can fly through the middle of one and drag the sun around while you do it.

Huge props to [Lovis Odin](https://github.com/lovisdotio), who made it. Getting clouds that look this good is hard. Getting them to run this smoothly on a web page is really impressive, and Lovis put the [code on GitHub](https://github.com/lovisdotio/cloud-lab) for anyone to use. If you like clouds even a little, go play with it.

I wanted clouds like that in a game, with planes to fly through them and people to shoot at.

## The game

Cloud Aces is a third-person WW1 dogfighter that runs in the browser. I wanted a cross between Crimson Skies and War Thunder: easy to fly, but with planes that look and break like real ones. You aim with the mouse, and it's you and five AI wingmen against six others. You can [play it here](https://asapefferman.com/cloud-aces/) on a computer with a mouse, in a current version of Chrome or Edge. The [code is on GitHub](https://github.com/AsaPefferman-UI/cloud-aces) too.

There are seven planes, and each one has its own guns. The Fokker D.VII carries two 20 mm cannons. The Albatros has one heavy gun that fires slowly and hits hard. The Camel has four machine guns that overheat fast, and the Bristol has slow-loading rockets and a gunner in the back who picks his own targets.

![The twin cannons on the D.VII, then the single heavy gun on the Albatros.](../../asa-portfolio/dist/assets/gallery/cloud-aces-guns.mp4)

## The clouds

The clouds were the most important part. They had to look good from far away and still hold up when you flew into them.

Cloud Lab was the reference. The game has its own renderer, written for WebGPU, but the basic idea is similar. Each cloud starts as a pile of overlapping blobs, which get merged together and then eaten away with 3D noise until the edges go wispy. The sunlight passing through them is worked out ahead of time and stored, so each frame can look it up.

![Between two clouds and out the other side. The hole in the big one is a tunnel you can fly through.](../../asa-portfolio/dist/assets/gallery/cloud-aces-clouds.mp4)

They're also where you hide. Fly into one and enemy markers disappear, leaving only rough arrows that grow as someone gets closer. That works both ways, since you can't see much either. Water beads up on the lens and smears off as you speed up. Some of the big towers have tunnels running straight through them.

![Going into a cloud with enemies close behind, and coming out the top.](../../asa-portfolio/dist/assets/gallery/cloud-aces-hiding.mp4)

On my RTX 5080, a full battle takes about 5 milliseconds a frame, which leaves plenty of room at 60 frames a second. I haven't tried it on anything slower yet.

## Getting it to feel right

I built it with Claude Code, which also modeled the planes by writing scripts for Blender. I decided what the game should be, flew it, and said what felt off.

The rockets were way too good. In test battles they hit 92% of the time, so now they can only turn so fast, and a hard break at the right moment will shake one. They're down to 39%.

The flaps took two tries. First they looked like they were peeling off the wing. The fix for that left them barely moving at all. Now they stay attached and you can actually see them work.

Then there's everything you only notice when it's missing. The camera kicks when you fire, and a cannon kicks harder than a light machine gun. Pull too hard in a turn and your vision starts to close in. Damage a wing and the plane drags to that side until you pick up repairs.

![Pulling out of a dive too hard.](../../asa-portfolio/dist/assets/gallery/cloud-aces-blackout.mp4)
![Oil on the lens, both wings damaged, and an engine on its way out.](../../asa-portfolio/dist/assets/gallery/cloud-aces-damage.mp4)

In college I tried everything I could find to make clouds. Now I can fly a biplane through them in a browser tab.
