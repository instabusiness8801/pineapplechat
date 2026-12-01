# Pineapple Social Café

## Testing locally

1. Run `npm ci`, then `npm start`. Open `http://localhost:3000` in two separate browser profiles, or one regular and one private window.
2. Enter chat in each window with a different guest name, a valid city and country, and an accepted 18+ profile. Click **Café Lobby**, customize each avatar, and click **Enter café**. Both avatars should appear, each with a yellow ring in its own window. Refresh and reopen to check that the avatar is saved.
3. Use arrow keys, WASD, or click an open floor tile to walk. On a touch device, drag the joystick. Check that a click across the bar walks around it and that you cannot enter the bar, walls, plants, or sofas.
4. Send a nearby message. It should appear as a speech bubble in both windows for about six seconds. Move more than five tiles apart and try again. Check that a link is rejected and a 21st message within a minute is rate-limited.
5. Tap the other avatar and click **Chat 1:1**. The existing chat pane should open with that person selected.
6. Close the café in one window. Its avatar should disappear in the other. Turn on **Hidden** before reentering. The hidden visitor should see the room and nearby speech, while the other visitor should see no hidden avatar or speech from that visitor.
7. Open `/world.html` directly to confirm it prompts you to enter through chat.
