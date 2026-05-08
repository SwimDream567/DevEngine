/**
 * 3D Model Asset URLs — Kenney Cube Pets + Furniture Kit (CC0)
 * Source: https://github.com/opencroc/cube-pets-office
 */

const localAsset = (path: string) => {
  const base = import.meta.env.BASE_URL === '/'
    ? '/'
    : import.meta.env.BASE_URL.replace(/\/+$/, '/')
  return encodeURI(`${base}${path.replace(/^\/+/, '')}`)
}

// ── Pet Models (15 animals) ──
export const PET_MODELS = {
  bunny:      localAsset('/kenney_cube-pets_1.0/Models/GLB format/animal-bunny.glb'),
  cat:        localAsset('/kenney_cube-pets_1.0/Models/GLB format/animal-cat.glb'),
  caterpillar:localAsset('/kenney_cube-pets_1.0/Models/GLB format/animal-caterpillar.glb'),
  chick:      localAsset('/kenney_cube-pets_1.0/Models/GLB format/animal-chick.glb'),
  cow:        localAsset('/kenney_cube-pets_1.0/Models/GLB format/animal-cow.glb'),
  dog:        localAsset('/kenney_cube-pets_1.0/Models/GLB format/animal-dog.glb'),
  elephant:   localAsset('/kenney_cube-pets_1.0/Models/GLB format/animal-elephant.glb'),
  fish:       localAsset('/kenney_cube-pets_1.0/Models/GLB format/animal-fish.glb'),
  giraffe:    localAsset('/kenney_cube-pets_1.0/Models/GLB format/animal-giraffe.glb'),
  hog:        localAsset('/kenney_cube-pets_1.0/Models/GLB format/animal-hog.glb'),
  lion:       localAsset('/kenney_cube-pets_1.0/Models/GLB format/animal-lion.glb'),
  monkey:     localAsset('/kenney_cube-pets_1.0/Models/GLB format/animal-monkey.glb'),
  parrot:     localAsset('/kenney_cube-pets_1.0/Models/GLB format/animal-parrot.glb'),
  pig:        localAsset('/kenney_cube-pets_1.0/Models/GLB format/animal-pig.glb'),
  tiger:      localAsset('/kenney_cube-pets_1.0/Models/GLB format/animal-tiger.glb'),
} as const

// ── Furniture Models ──
export const FURNITURE_MODELS = {
  // Desk & Chair
  desk:             localAsset('/kenney_furniture-kit/Models/GLTF format/desk.glb'),
  deskCorner:       localAsset('/kenney_furniture-kit/Models/GLTF format/deskCorner.glb'),
  chairDesk:        localAsset('/kenney_furniture-kit/Models/GLTF format/chairDesk.glb'),
  chair:            localAsset('/kenney_furniture-kit/Models/GLTF format/chair.glb'),
  chairCushion:     localAsset('/kenney_furniture-kit/Models/GLTF format/chairCushion.glb'),
  chairRounded:     localAsset('/kenney_furniture-kit/Models/GLTF format/chairRounded.glb'),
  chairModernCushion: localAsset('/kenney_furniture-kit/Models/GLTF format/chairModernCushion.glb'),
  // Computer
  computerScreen:   localAsset('/kenney_furniture-kit/Models/GLTF format/computerScreen.glb'),
  computerKeyboard: localAsset('/kenney_furniture-kit/Models/GLTF format/computerKeyboard.glb'),
  computerMouse:    localAsset('/kenney_furniture-kit/Models/GLTF format/computerMouse.glb'),
  laptop:           localAsset('/kenney_furniture-kit/Models/GLTF format/laptop.glb'),
  // Bookcase & Books
  bookcaseOpen:     localAsset('/kenney_furniture-kit/Models/GLTF format/bookcaseOpen.glb'),
  bookcaseOpenLow:  localAsset('/kenney_furniture-kit/Models/GLTF format/bookcaseOpenLow.glb'),
  bookcaseClosed:   localAsset('/kenney_furniture-kit/Models/GLTF format/bookcaseClosed.glb'),
  bookcaseClosedWide: localAsset('/kenney_furniture-kit/Models/GLTF format/bookcaseClosedWide.glb'),
  books:            localAsset('/kenney_furniture-kit/Models/GLTF format/books.glb'),
  // Lighting
  lampRoundTable:   localAsset('/kenney_furniture-kit/Models/GLTF format/lampRoundTable.glb'),
  lampRoundFloor:   localAsset('/kenney_furniture-kit/Models/GLTF format/lampRoundFloor.glb'),
  lampSquareTable:  localAsset('/kenney_furniture-kit/Models/GLTF format/lampSquareTable.glb'),
  lampSquareFloor:  localAsset('/kenney_furniture-kit/Models/GLTF format/lampSquareFloor.glb'),
  lampSquareCeiling:localAsset('/kenney_furniture-kit/Models/GLTF format/lampSquareCeiling.glb'),
  lampWall:         localAsset('/kenney_furniture-kit/Models/GLTF format/lampWall.glb'),
  // Plants
  plantSmall1:      localAsset('/kenney_furniture-kit/Models/GLTF format/plantSmall1.glb'),
  plantSmall2:      localAsset('/kenney_furniture-kit/Models/GLTF format/plantSmall2.glb'),
  plantSmall3:      localAsset('/kenney_furniture-kit/Models/GLTF format/plantSmall3.glb'),
  plantLarge:       localAsset('/kenney_furniture-kit/Models/GLTF format/plantLarge.glb'),
  pottedPlant:      localAsset('/kenney_furniture-kit/Models/GLTF format/pottedPlant.glb'),
  // Tables
  table:            localAsset('/kenney_furniture-kit/Models/GLTF format/table.glb'),
  tableRound:       localAsset('/kenney_furniture-kit/Models/GLTF format/tableRound.glb'),
  tableGlass:       localAsset('/kenney_furniture-kit/Models/GLTF format/tableGlass.glb'),
  tableCoffee:      localAsset('/kenney_furniture-kit/Models/GLTF format/tableCoffee.glb'),
  tableCoffeeSquare:localAsset('/kenney_furniture-kit/Models/GLTF format/tableCoffeeSquare.glb'),
  tableCoffeeGlass: localAsset('/kenney_furniture-kit/Models/GLTF format/tableCoffeeGlass.glb'),
  tableCoffeeGlassSquare: localAsset('/kenney_furniture-kit/Models/GLTF format/tableCoffeeGlassSquare.glb'),
  sideTable:        localAsset('/kenney_furniture-kit/Models/GLTF format/sideTable.glb'),
  sideTableDrawers: localAsset('/kenney_furniture-kit/Models/GLTF format/sideTableDrawers.glb'),
  // Rugs
  rugRounded:       localAsset('/kenney_furniture-kit/Models/GLTF format/rugRounded.glb'),
  rugRectangle:     localAsset('/kenney_furniture-kit/Models/GLTF format/rugRectangle.glb'),
  rugRound:         localAsset('/kenney_furniture-kit/Models/GLTF format/rugRound.glb'),
  rugSquare:        localAsset('/kenney_furniture-kit/Models/GLTF format/rugSquare.glb'),
  rugDoormat:       localAsset('/kenney_furniture-kit/Models/GLTF format/rugDoormat.glb'),
  // Lounge / Sofa
  loungeChair:      localAsset('/kenney_furniture-kit/Models/GLTF format/loungeChair.glb'),
  loungeChairRelax: localAsset('/kenney_furniture-kit/Models/GLTF format/loungeChairRelax.glb'),
  loungeDesignChair:localAsset('/kenney_furniture-kit/Models/GLTF format/loungeDesignChair.glb'),
  loungeSofa:       localAsset('/kenney_furniture-kit/Models/GLTF format/loungeSofa.glb'),
  loungeSofaCorner: localAsset('/kenney_furniture-kit/Models/GLTF format/loungeSofaCorner.glb'),
  loungeSofaLong:   localAsset('/kenney_furniture-kit/Models/GLTF format/loungeSofaLong.glb'),
  loungeDesignSofa: localAsset('/kenney_furniture-kit/Models/GLTF format/loungeDesignSofa.glb'),
  loungeDesignSofaCorner: localAsset('/kenney_furniture-kit/Models/GLTF format/loungeDesignSofaCorner.glb'),
  // Storage & Cabinet
  cabinetTelevision:localAsset('/kenney_furniture-kit/Models/GLTF format/cabinetTelevision.glb'),
  cabinetBed:       localAsset('/kenney_furniture-kit/Models/GLTF format/cabinetBed.glb'),
  // Entertainment
  televisionModern: localAsset('/kenney_furniture-kit/Models/GLTF format/televisionModern.glb'),
  radio:            localAsset('/kenney_furniture-kit/Models/GLTF format/radio.glb'),
  speaker:          localAsset('/kenney_furniture-kit/Models/GLTF format/speaker.glb'),
  speakerSmall:     localAsset('/kenney_furniture-kit/Models/GLTF format/speakerSmall.glb'),
  // Accessories
  coatRack:         localAsset('/kenney_furniture-kit/Models/GLTF format/coatRack.glb'),
  coatRackStanding: localAsset('/kenney_furniture-kit/Models/GLTF format/coatRackStanding.glb'),
  trashcan:         localAsset('/kenney_furniture-kit/Models/GLTF format/trashcan.glb'),
  cardboardBoxClosed: localAsset('/kenney_furniture-kit/Models/GLTF format/cardboardBoxClosed.glb'),
  bear:             localAsset('/kenney_furniture-kit/Models/GLTF format/bear.glb'),
  pillow:           localAsset('/kenney_furniture-kit/Models/GLTF format/pillow.glb'),
  pillowBlue:       localAsset('/kenney_furniture-kit/Models/GLTF format/pillowBlue.glb'),
  // Kitchen / Coffee area
  kitchenCoffeeMachine: localAsset('/kenney_furniture-kit/Models/GLTF format/kitchenCoffeeMachine.glb'),
  kitchenMicrowave: localAsset('/kenney_furniture-kit/Models/GLTF format/kitchenMicrowave.glb'),
  kitchenFridge:    localAsset('/kenney_furniture-kit/Models/GLTF format/kitchenFridge.glb'),
  kitchenFridgeSmall: localAsset('/kenney_furniture-kit/Models/GLTF format/kitchenFridgeSmall.glb'),
  toaster:          localAsset('/kenney_furniture-kit/Models/GLTF format/toaster.glb'),
  kitchenBlender:   localAsset('/kenney_furniture-kit/Models/GLTF format/kitchenBlender.glb'),
  // Architecture
  floorFull:        localAsset('/kenney_furniture-kit/Models/GLTF format/floorFull.glb'),
  floorHalf:        localAsset('/kenney_furniture-kit/Models/GLTF format/floorHalf.glb'),
  floorCornerRound: localAsset('/kenney_furniture-kit/Models/GLTF format/floorCornerRound.glb'),
  wallCorner:       localAsset('/kenney_furniture-kit/Models/GLTF format/wallCorner.glb'),
  wallCornerRond:   localAsset('/kenney_furniture-kit/Models/GLTF format/wallCornerRond.glb'),
  wallWindow:       localAsset('/kenney_furniture-kit/Models/GLTF format/wallWindow.glb'),
  wallWindowSlide:  localAsset('/kenney_furniture-kit/Models/GLTF format/wallWindowSlide.glb'),
  wallDoorway:      localAsset('/kenney_furniture-kit/Models/GLTF format/wallDoorway.glb'),
  wallDoorwayWide:  localAsset('/kenney_furniture-kit/Models/GLTF format/wallDoorwayWide.glb'),
  paneling:         localAsset('/kenney_furniture-kit/Models/GLTF format/paneling.glb'),
  // Stool
  stoolBar:         localAsset('/kenney_furniture-kit/Models/GLTF format/stoolBar.glb'),
  stoolBarSquare:   localAsset('/kenney_furniture-kit/Models/GLTF format/stoolBarSquare.glb'),
} as const
