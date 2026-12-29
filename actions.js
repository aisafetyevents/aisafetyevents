// The page aisafetyevents.com/action: tools for telling the people in power about AI risk.
//
//   country  as lib/places.js names it, or '' for tools that work anywhere
//   act      what the visitor does: Call, Email or Sign. The rows of a country stand in that order.
//   title    the row, as something to do
//   by       who runs it. Always named, because each group asks for something else
//   asks     what the page asks for, in its own terms, from the page itself
//   url      the tool itself, not a page about it
//
// What belongs here is in docs/PRODUCT.md. Open the page and check it before adding a row. A tool that is only about
// one bill goes out of date with that bill: leave it out, or take it off in time.
// The daily "Find new communities" workflow opens every address and reports the ones that are gone.
export default [
  { country: 'USA', act: 'Call', title: 'Call your members of Congress', by: 'Lightcone Infrastructure', asks: 'You choose what to ask for and get a script', url: 'https://callcongress.ai/' },
  { country: 'USA', act: 'Call', title: 'Call your senators', by: 'ControlAI', asks: 'Asks for a ban on “runaway machine intelligence”', url: 'https://act.controlai.org/actions/call-your-representative?country=us' },
  { country: 'USA', act: 'Email', title: 'Email your members of Congress', by: 'ControlAI', asks: 'Asks for a ban on “runaway machine intelligence”', url: 'https://act.controlai.org/actions/contact-your-representatives?country=us' },
  { country: 'USA', act: 'Email', title: 'Email your federal and state officials', by: 'Center for AI Safety', asks: 'Asks for AI regulation, on the issues you choose', url: 'https://safe.ai/act' },
  { country: 'USA', act: 'Email', title: 'Email your members of Congress', by: 'Future of Life Institute', asks: 'Asks for action on unsafe AI development', url: 'https://futureoflife.org/take-action/contact-your-legislator/' },

  { country: 'Australia', act: 'Email', title: 'Find and contact your MP and senators', by: 'Good Ancestors', asks: 'You write your own message', url: 'https://www.australiansforaisafety.com.au/advocacy/contact-politicians' },

  { country: 'Canada', act: 'Email', title: 'Email your MP', by: 'PauseAI Canada', asks: 'Asks for international safeguards for advanced AI', url: 'https://pauseai.ca/en/contact-your-mp' },
  { country: 'Canada', act: 'Email', title: 'Email your MP', by: 'ControlAI', asks: 'Asks for a ban on “runaway machine intelligence”', url: 'https://act.controlai.org/actions/contact-your-representatives?country=ca' },
  { country: 'Canada', act: 'Email', title: 'Write to your MP and a second parliamentarian', by: 'PauseAI Ottawa', asks: 'Asks for a meeting, and a treaty on superintelligence', url: 'https://michaelbraden.ca/write-to-parliament/' },

  { country: 'Germany', act: 'Email', title: 'Email your members of the Bundestag', by: 'ControlAI', asks: 'Asks for a ban on “runaway machine intelligence”', url: 'https://act.controlai.org/actions/contact-your-representatives?country=de' },

  { country: 'UK', act: 'Email', title: 'Email your MP', by: 'ControlAI', asks: 'Asks for a ban on “runaway machine intelligence”', url: 'https://act.controlai.org/actions/contact-your-representatives?country=uk' },
  { country: 'UK', act: 'Email', title: 'Email your MP', by: 'PauseAI UK', asks: 'Asks for support for the Artificial Superintelligence Bill', url: 'https://pauseai.uk/campaigns/support-sobel-bill' },

  { country: '', act: 'Email', title: 'Write an email to a politician', by: 'PauseAI Global', asks: 'Asks for a pause on the most advanced AI. You find the address yourself', url: 'https://pauseai.info/email-builder' },
  { country: '', act: 'Sign', title: 'Sign the Statement on Superintelligence', by: 'Future of Life Institute', asks: 'Calls for no superintelligence until it is safe and the public wants it', url: 'https://superintelligence-statement.org/' },
  { country: '', act: 'Sign', title: 'Sign the PauseAI statement', by: 'PauseAI Global', asks: 'Calls for a treaty to pause training of the most powerful AI. Your name is public unless you choose otherwise', url: 'https://pauseai.info/statement' },
];
