import asyncio

import looprail
from looprail.protocol import QuestionEvent


async def main() -> None:
    async with looprail.run("checks", inputs={"dir": "."}) as run:
        async for event in run.events():
            if isinstance(event, QuestionEvent):
                await run.answer(event.id, action="retry")
    print(run.result.outputs)


asyncio.run(main())
