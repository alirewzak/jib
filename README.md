# Jib

A personal money app in Persian. It is an offline web app: nothing leaves the device, there is no server and no tracking.

- Money in and out, limits per category, accounts, a calendar of spending
- Everything on the disk is locked with a passcode (AES-256-GCM, the key from PBKDF2-SHA-256), optionally opened with Face ID or Windows Hello
- Messages of a bank: the user shows once which number is what, then the next ones are written down by themselves. From a message with a password only the name of the shop is used, and the phone takes the password out before it writes anything down. Of the others only the numbers and the few words around them are kept, locked like everything else
- Costs that several people share, on a journey, at lunch or in a flat: who paid, for whom it was, equally or with an own amount for each, and at the end who gives whom how much with as few payments as possible. In the books of the user only the own part is spent
- Two devices are made the same with a backup file that is locked too
- A small "i" beside every part says what it is for. From there, or from the settings, the user writes down what went wrong or an idea, with pictures; all of it goes out as one PDF, together with the last taps before it, and those hold no name and no amount

The app: https://alirewzak.github.io/jib/ (the branch `gh-pages` holds the finished site)

No personal data belongs in this repository. All numbers in the sample and the tests are made up.

## Work on it

```sh
npm install --ignore-scripts
npm run dev      # http://localhost:5199
npm test         # money, dates, limits, bank messages, merging, locking
npm run build    # type check and the finished site in dist/
npm run e2e      # uses the finished site in Edge like a person would; with ENGINE=webkit in the engine of Safari
npm run icons    # draws the PNG icons again from public/icon.svg
```

`src/core` holds the rules and knows nothing of the screen, `src/vault` locks and stores, `src/app` is what is seen.

## Made with

- [Vazirmatn](https://github.com/rastikerdar/vazirmatn) and [Baloo Bhaijaan 2](https://github.com/EkType/Baloo2), SIL Open Font License 1.1
- Shapes of the icons from [Lucide](https://lucide.dev), ISC License
- [React](https://react.dev) and [Vite](https://vite.dev), MIT License

The full texts of the licences are in `public/licenses.txt`.
