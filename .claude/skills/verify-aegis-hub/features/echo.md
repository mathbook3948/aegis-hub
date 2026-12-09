# Echo

Echo lets a user type a message and see the background server answer with it, which proves the renderer to server round trip.

## Sub-features

- `echo-button` sends the message when `Send` is chosen.
- `echo-enter` sends the message when Enter is pressed in the message box.

## How to get to it (user POV)

- Open `Server` in the sidebar, type into the `message` input in the Echo panel, and choose `Send`.
- Type into the `message` input and press Enter.

## Driving it with scripts/app.ts

Preconditions:

- `node scripts/app.ts doctor` passes.
- The Server page is open. The Echo panel shows no reply yet on a fresh launch.

- **Button entry.** Run `node scripts/app.ts fill '[placeholder="message"]' 'hello echo'` and `node scripts/app.ts click 'role=button[name="Send"]'`. Run `node scripts/app.ts wait 'text=server says: hello echo'`, then `node scripts/app.ts text`. Output contains `server says: hello echo`.
- **Enter entry.** Run `node scripts/app.ts fill '[placeholder="message"]' 'via enter'` and `node scripts/app.ts press '[placeholder="message"]' Enter`. Output of `text` contains `server says: via enter` and no longer the earlier reply.
- **Proof.** Run `node scripts/app.ts shot` and open the file with the Read tool. It shows the reply under the input.

## Gotchas

- The reply is replaced, not appended, by each send.
- Sending an empty message returns `server says: ` with nothing after it.
- `call echo.say` does not prove this feature. Drive the input.
